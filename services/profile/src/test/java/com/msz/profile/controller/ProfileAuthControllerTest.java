package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.InMemoryProfileAuthDao;
import com.msz.profile.application.profile.ProfileAuthService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.pojo.entity.ProfileAuth;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 5.1 的控制器用例（真实 {@code PUT /profile/auth} 端点）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileAuthController} + 真实
 * {@link ProfileAuthService} + 内存 {@link InMemoryProfileAuthDao}（不连 MySQL，design D10）+
 * 真实 {@link GlobalExceptionHandler}。因此 HTTP 状态、业务码、信封、库内六类来源行、审计与事务
 * 次数都是端到端可验的。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>六类来源落库：一次授权后 {@code profile_auth} 恰有六行（可切换三类 + 实名/购买/主动完善默认口径）；</li>
 *   <li>可切换三类（{@code RESUME} / {@code BEHAVIOR} / {@code REVIEW}）授权与撤回都落库，撤回写
 *       {@code revoked_at}，每次操作各写一条 {@code AUTH} 审计，且与状态变更同一次事务；</li>
 *   <li>幂等：同一（账户 × 数据源）重复提交<b>只有一行</b>，{@code auth_id} / {@code created_at} 不变；</li>
 *   <li>不可切换三类（{@code REALNAME} / {@code PURCHASE} / {@code MANUAL}）被拒：{@code 400 + 1003}
 *       且明确说明「不可在此处切换」，<b>不写行、不写审计、不开事务</b>；</li>
 *   <li>未登录 {@code 401 + 2001}；审计写失败 {@code 500 + 5001} 且授权状态回滚（同事务）。</li>
 * </ul>
 */
class ProfileAuthControllerTest {

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;
    private static final String TRACE_ID = "g5a-auth-5f2b9c1e";
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileAuthDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileAuthDao();
        mvc = mvcOf(store);
    }

    // ------------------------------------------------------- 六类来源 + 可切换三类

    @Test
    @DisplayName("5.1 授权 BEHAVIOR：200 + 状态落库、六类来源各一行、一条 AUTH 审计、同一次事务")
    void authorizesBehaviorAndPersistsAllSixSources() throws Exception {
        MvcResult result = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\",\"authorized\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.source").value("BEHAVIOR"))
                .andExpect(jsonPath("$.data.authorized").value(true))
                .andReturn();

        // 响应 updatedAt 与库内 updated_at 同值（ISO-8601 UTC 文本）
        ProfileAuth behavior = store.authOf(ACCOUNT, "BEHAVIOR");
        assertThat(behavior).isNotNull();
        assertThat(behavior.isAuthorized()).isTrue();
        assertThat(behavior.getRevokedAt()).isNull();
        assertThat(Instant.parse(json(result).path("data").path("updatedAt").asText()))
                .isEqualTo(behavior.getUpdatedAt().toInstant(ZoneOffset.UTC));

        // 六类来源落库：一行一来源，默认授权口径（协议/自愿）与 er.md §6.2 一致
        assertThat(store.authRows(ACCOUNT)).hasSize(6);
        assertThat(sourceTypes()).containsExactlyInAnyOrder(
                "REALNAME", "RESUME", "BEHAVIOR", "REVIEW", "PURCHASE", "MANUAL");
        assertThat(store.authOf(ACCOUNT, "REALNAME").isAuthorized()).as("实名按注册协议").isTrue();
        assertThat(store.authOf(ACCOUNT, "MANUAL").isAuthorized()).as("主动完善为自愿自述").isTrue();
        assertThat(store.authOf(ACCOUNT, "PURCHASE").isAuthorized()).as("购买在 M1 未授权").isFalse();
        assertThat(store.authOf(ACCOUNT, "RESUME").isAuthorized()).isFalse();
        assertThat(store.authOf(ACCOUNT, "REVIEW").isAuthorized()).isFalse();

        // AUTH 审计与状态变更同一次事务
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("AUTH");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("授权行为数据");
        assertThat(store.audits.get(0).getAccountId()).isEqualTo(ACCOUNT);
        assertThat(store.audits.get(0).getAuditId()).isPositive();
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("5.1 撤回 BEHAVIOR：authorized=false + revoked_at 落库 + 一条「撤回行为数据授权」审计")
    void revokeMarksUnauthorizedAndRecordsRevokedAt() throws Exception {
        mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\",\"authorized\":true}"))
                .andExpect(status().isOk());
        store.audits.clear();

        MvcResult result = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\",\"authorized\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authorized").value(false))
                .andReturn();

        ProfileAuth behavior = store.authOf(ACCOUNT, "BEHAVIOR");
        assertThat(behavior.isAuthorized()).isFalse();
        assertThat(behavior.getRevokedAt()).isNotNull();
        assertThat(json(result).path("data").path("source").asText()).isEqualTo("BEHAVIOR");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("AUTH");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("撤回行为数据授权");
    }

    @Test
    @DisplayName("5.1 重复提交幂等：同（账户 × 数据源）只有一行，auth_id 与 created_at 不变，每次操作各留痕")
    void duplicateSubmissionReusesRow() throws Exception {
        String body = "{\"source\":\"REVIEW\",\"authorized\":true}";
        mvc.perform(self(put("/profile/auth")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
        ProfileAuth first = copyOf(store.authOf(ACCOUNT, "REVIEW"));

        MvcResult second = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn();

        ProfileAuth secondRow = store.authOf(ACCOUNT, "REVIEW");
        assertThat(json(second).path("data").path("authorized").asBoolean()).isTrue();
        assertThat(secondRow.getAuthId()).as("复用原记录：auth_id 不变").isEqualTo(first.getAuthId());
        assertThat(secondRow.getCreatedAt()).as("复用原记录：created_at 不变")
                .isEqualTo(first.getCreatedAt());
        // 只有一行：六类来源各一行，REVIEW 没有被插入第二行
        assertThat(store.authRows(ACCOUNT)).hasSize(6);
        assertThat(sourceTypes().stream().filter("REVIEW"::equals)).hasSize(1);
        // 审计每次操作都留痕（状态幂等，操作不合并）
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits).allSatisfy(
                audit -> assertThat(audit.getAction()).isEqualTo("AUTH"));
    }

    @Test
    @DisplayName("5.1 重复撤回不顺延 revoked_at：第二次撤回沿用首次撤回时间")
    void repeatedRevokeKeepsFirstRevokedAt() throws Exception {
        mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"RESUME\",\"authorized\":false}"))
                .andExpect(status().isOk());
        LocalDateTime firstRevokedAt = store.authOf(ACCOUNT, "RESUME").getRevokedAt();

        mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"RESUME\",\"authorized\":false}"))
                .andExpect(status().isOk());

        assertThat(store.authOf(ACCOUNT, "RESUME").getRevokedAt()).isEqualTo(firstRevokedAt);
    }

    // ------------------------------------------------------------ 不可切换来源被拒

    @Test
    @DisplayName("5.1 不可切换来源（REALNAME / PURCHASE / MANUAL）：400 + 1003，说明不可在此处切换，且不写行不写审计")
    void nonSwitchableSourcesAreRejected() throws Exception {
        for (String source : List.of("REALNAME", "PURCHASE", "MANUAL")) {
            MvcResult result = mvc.perform(self(put("/profile/auth"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"source\":\"" + source + "\",\"authorized\":false}"))
                    .andExpect(status().isBadRequest())
                    .andReturn();

            JsonNode body = json(result);
            assertThat(body.get("code").asInt())
                    .as("%s 应返回参数段业务码", source).isEqualTo(ErrorCode.PARAM_RANGE);
            assertThat(body.get("message").asText())
                    .isEqualTo(ErrorCode.message(ErrorCode.PARAM_RANGE));
            // N1：拒绝理由经 data.details.reason 对外可见（不再只进服务端日志）
            assertThat(body.path("data").path("reason").asText())
                    .as("%s 的拒绝理由必须对调用方可见", source)
                    .contains("不可在此处切换")
                    .contains(source);
        }
        assertThat(store.authRows(ACCOUNT)).as("被拒请求不落任何授权行").isEmpty();
        assertThat(store.audits).as("被拒请求不写审计").isEmpty();
        assertThat(store.transactions).as("校验先于事务").isZero();
    }

    @Test
    @DisplayName("5.1 非法来源与缺失字段：六类之外 → 400 + 1003；缺 source / authorized → 400 + 1001")
    void unknownSourceAndMissingFieldsAreRejected() throws Exception {
        MvcResult unknown = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"COOKIE\",\"authorized\":true}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(unknown).get("code").asInt()).isEqualTo(ErrorCode.PARAM_RANGE);

        MvcResult missingSource = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"authorized\":true}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(missingSource).get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);

        MvcResult missingAuthorized = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\"}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(missingAuthorized).get("code").asInt())
                .as("缺 authorized 不得静默当成撤回").isEqualTo(ErrorCode.PARAM_MISSING);

        assertThat(store.authRows(ACCOUNT)).isEmpty();
        assertThat(store.audits).isEmpty();
        assertThat(store.transactions).isZero();
    }

    // ------------------------------------------------------------------ 鉴权 / 事务

    @Test
    @DisplayName("5.1 缺 X-User-Id：401 + 2001，不写行、不写审计、不开事务")
    void missingUserIdReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(put("/profile/auth")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\",\"authorized\":true}")
                        .header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(json(result).get("data").isNull()).isTrue();
        assertThat(store.authRows(ACCOUNT)).isEmpty();
        assertThat(store.audits).isEmpty();
        assertThat(store.transactions).isZero();
    }

    @Test
    @DisplayName("5.1 审计写失败：整体失败 500 + 5001，授权状态不被改成授权（同事务回滚）")
    void authorizationRollsBackWhenAuditFails() throws Exception {
        store.failAuditInsert = true;

        MvcResult result = mvc.perform(self(put("/profile/auth"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"BEHAVIOR\",\"authorized\":true}"))
                .andExpect(status().isInternalServerError())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(store.authRows(ACCOUNT)).as("六类默认行也不得残留").isEmpty();
        assertThat(store.audits).isEmpty();
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileAuthDao dao) {
        ProfileAuthService service = new ProfileAuthService(dao, new ProfileAuditIdSource());
        return MockMvcBuilders.standaloneSetup(new ProfileAuthController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 统一带上本人身份头与 traceId。 */
    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private List<String> sourceTypes() {
        return store.authRows(ACCOUNT).stream().map(ProfileAuth::getSourceType).toList();
    }

    private static ProfileAuth copyOf(ProfileAuth source) {
        ProfileAuth copy = new ProfileAuth();
        copy.setAuthId(source.getAuthId());
        copy.setAccountId(source.getAccountId());
        copy.setSourceType(source.getSourceType());
        copy.setAuthorized(source.isAuthorized());
        copy.setRevokedAt(source.getRevokedAt());
        copy.setCreatedAt(source.getCreatedAt());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}