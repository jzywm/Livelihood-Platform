package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.InMemoryProfileStateDao;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.application.profile.ProfileRightsService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import com.msz.profile.pojo.entity.Profile;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 4.1 / 4.2 / 4.3 的控制器用例（真实四权端点 + 真实内部读端点）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileRightsController} +
 * 真实 {@link InternalProfileController} + 真实应用层 + 内存 {@link InMemoryProfileStateDao}
 * （不连 MySQL，design D10）+ 真实 {@link GlobalExceptionHandler} + 真实
 * {@link InternalTokenFilter}。因此状态、期限、审计、事务次数与降级后的内部读响应都是端到端可验的。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>4.1 关闭个性化：{@code 200 + DISABLED}、库内 {@code auth_status=DISABLED}、一条
 *       {@code OPT_OUT} 审计、与状态变更同一次事务；重复调用幂等且每次留痕；无画像行时先建档；</li>
 *   <li>4.2 删除：软删 {@code status=DELETED}、写 {@code deleted_at} 与
 *       {@code cleanup_deadline=deleted_at+30 天}、返回 {@code cleanupDays=30} + 附加
 *       {@code cleanupDeadline}、一条 {@code DELETE} 审计；重复删除不顺延期限；无画像行时立墓碑；</li>
 *   <li>4.3 降级：关闭 / 删除后<b>真实调用内部读</b>——POST 返回 {@code 200} + 空权重 +
 *       {@code personalized=false}，GET 返回 {@code 200} + {@code minorFlag=false} +
 *       {@code ageBand=null}，均不返回 5xx；</li>
 *   <li>未登录 401 + 2001、越权 403 + 2002（两个端点各一条）；审计写失败 → 500 + 5001 且状态不变
 *       （design D5 同事务）。</li>
 * </ul>
 */
class ProfileRightsControllerTest {

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;
    /** 他人账户号（越权用例）。 */
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final String TRACE_ID = "g4-rights-5f2b9c1e";
    /** 内部 Token 期望值（E-35 口径，测试内自定）。 */
    private static final String INTERNAL_TOKEN = "g4-internal-token";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileStateDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        mvc = mvcOf(store);
        store.seedProfile(profile());
    }

    // ------------------------------------------------------------ 4.1 关闭个性化

    @Test
    @DisplayName("4.1 POST /profile/me/opt-out：200 + DISABLED、库内 auth_status=DISABLED、一条 OPT_OUT 审计、同一次事务")
    void optOutDisablesAndWritesAudit() throws Exception {
        MvcResult result = mvc.perform(self(post("/profile/me/opt-out")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andReturn();

        assertThat(json(result).path("data").path("status").asText()).isEqualTo("DISABLED");
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("OPT_OUT");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("关闭个性化");
        assertThat(store.audits.get(0).getAccountId()).isEqualTo(ACCOUNT);
        assertThat(store.audits.get(0).getAuditId()).isPositive();
        assertThat(store.transactions).isEqualTo(1);
        // 关闭不动标签快照（降级在读取侧判状态，R4）
        assertThat(store.profileOf(ACCOUNT).getTags()).contains("品类偏好");
    }

    @Test
    @DisplayName("4.1 重复关闭幂等：两次都是 200 + DISABLED，每次操作各追加一条 OPT_OUT 审计")
    void optOutIsIdempotentAndAuditsEachCall() throws Exception {
        mvc.perform(self(post("/profile/me/opt-out"))).andExpect(status().isOk());
        MvcResult second = mvc.perform(self(post("/profile/me/opt-out")))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(second).path("data").path("status").asText()).isEqualTo("DISABLED");
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits).allSatisfy(audit -> assertThat(audit.getAction()).isEqualTo("OPT_OUT"));
    }

    @Test
    @DisplayName("4.1 无画像行时关闭个性化：先建档再切 DISABLED，仍写审计并返回 200")
    void optOutCreatesProfileRowWhenAbsent() throws Exception {
        InMemoryProfileStateDao empty = new InMemoryProfileStateDao();
        MockMvc emptyMvc = mvcOf(empty);

        MvcResult result = emptyMvc.perform(self(post("/profile/me/opt-out")))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(result).path("data").path("status").asText()).isEqualTo("DISABLED");
        assertThat(empty.profileOf(ACCOUNT)).isNotNull();
        assertThat(empty.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(empty.audits).hasSize(1);
        assertThat(empty.audits.get(0).getAction()).isEqualTo("OPT_OUT");
    }

    // ---------------------------------------------------------------- 4.2 删除画像

    @Test
    @DisplayName("4.2 DELETE /profile/me：软删 DELETED + deleted_at + cleanup_deadline=+30 天 + cleanupDays=30 + DELETE 审计")
    void deleteSoftDeletesWithThirtyDayDeadline() throws Exception {
        MvcResult result = mvc.perform(self(delete("/profile/me")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DELETED"))
                .andExpect(jsonPath("$.data.cleanupDays").value(30))
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(data.path("cleanupDeadline").isTextual())
                .as("响应必须含 cleanup_deadline 的具体时刻").isTrue();

        Profile stored = store.profileOf(ACCOUNT);
        assertThat(stored.getStatus()).isEqualTo("DELETED");
        assertThat(stored.getDeletedAt()).isNotNull();
        assertThat(stored.getCleanupDeadline()).isEqualTo(stored.getDeletedAt().plusDays(30));
        assertThat(Instant.parse(data.path("cleanupDeadline").asText()))
                .as("响应期限 = 库内 cleanup_deadline")
                .isEqualTo(stored.getCleanupDeadline().toInstant(ZoneOffset.UTC));

        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("DELETE");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("删除画像");
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("4.2 重复删除幂等：第二次仍 200，沿用首次 deleted_at / cleanup_deadline（不顺延 30 天），每次留痕")
    void deleteIsIdempotentAndKeepsOriginalDeadline() throws Exception {
        MvcResult first = mvc.perform(self(delete("/profile/me"))).andExpect(status().isOk()).andReturn();
        String firstDeadline = json(first).path("data").path("cleanupDeadline").asText();
        LocalDateTime firstDeletedAt = store.profileOf(ACCOUNT).getDeletedAt();

        MvcResult second = mvc.perform(self(delete("/profile/me")))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(second).path("data").path("status").asText()).isEqualTo("DELETED");
        assertThat(json(second).path("data").path("cleanupDeadline").asText())
                .as("重复删除不顺延清理期限").isEqualTo(firstDeadline);
        assertThat(store.profileOf(ACCOUNT).getDeletedAt()).isEqualTo(firstDeletedAt);
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits).allSatisfy(audit -> assertThat(audit.getAction()).isEqualTo("DELETE"));
    }

    @Test
    @DisplayName("4.2 无画像行时删除：立墓碑（DELETED + 30 天期限），返回 200 并写 DELETE 审计")
    void deleteCreatesTombstoneWhenAbsent() throws Exception {
        InMemoryProfileStateDao empty = new InMemoryProfileStateDao();
        MockMvc emptyMvc = mvcOf(empty);

        MvcResult result = emptyMvc.perform(self(delete("/profile/me")))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(result).path("data").path("cleanupDays").asInt()).isEqualTo(30);
        assertThat(empty.profileOf(ACCOUNT)).isNotNull();
        assertThat(empty.profileOf(ACCOUNT).getStatus()).isEqualTo("DELETED");
        assertThat(empty.profileOf(ACCOUNT).getCleanupDeadline())
                .isEqualTo(empty.profileOf(ACCOUNT).getDeletedAt().plusDays(30));
        assertThat(empty.audits).hasSize(1);
        assertThat(empty.audits.get(0).getAction()).isEqualTo("DELETE");
    }

    // -------------------------------------------------- 4.3 关闭 / 删除后推荐降级

    @Test
    @DisplayName("4.3 关闭个性化后内部读（GET + POST）：200、weights=[]、personalized=false、未成年标识与年龄段仍未知")
    void internalReadDegradesAfterOptOut() throws Exception {
        mvc.perform(self(post("/profile/me/opt-out"))).andExpect(status().isOk());

        JsonNode postRead = internalRead();
        assertThat(postRead.path("minorFlag").asBoolean()).isFalse();
        assertThat(postRead.path("ageBand").isNull()).isTrue();
        assertThat(postRead.path("weights")).isEmpty();
        assertThat(postRead.path("personalized").asBoolean()).isFalse();

        MvcResult getResult = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode getRead = json(getResult).path("data");
        // GET 只承诺 minorFlag / ageBand（design D4）；降级后仍是未知
        assertThat(getRead.path("minorFlag").asBoolean()).isFalse();
        assertThat(getRead.path("ageBand").isNull()).isTrue();
    }

    @Test
    @DisplayName("4.3 删除画像后内部读（GET + POST）：200、weights=[]、personalized=false，不返回 5xx")
    void internalReadDegradesAfterDelete() throws Exception {
        mvc.perform(self(delete("/profile/me"))).andExpect(status().isOk());

        JsonNode postRead = internalRead();
        assertThat(postRead.path("minorFlag").asBoolean()).isFalse();
        assertThat(postRead.path("ageBand").isNull()).isTrue();
        assertThat(postRead.path("weights")).isEmpty();
        assertThat(postRead.path("personalized").asBoolean()).isFalse();

        MvcResult getResult = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode getRead = json(getResult).path("data");
        // GET 只承诺 minorFlag / ageBand（design D4）；删除后仍是未知，且不返回 5xx
        assertThat(getRead.path("minorFlag").asBoolean()).isFalse();
        assertThat(getRead.path("ageBand").isNull()).isTrue();
    }

    // --------------------------------------------------------- 未登录 / 越权 / 事务

    @Test
    @DisplayName("4.1 缺 X-User-Id：opt-out → 401 + 2001，不写审计、不开事务")
    void optOutWithoutUserIdReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(post("/profile/me/opt-out").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(json(result).get("data").isNull()).isTrue();
        assertThat(store.transactions).isZero();
        assertThat(store.audits).isEmpty();
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("ENABLED");
    }

    @Test
    @DisplayName("4.2 缺 X-User-Id：DELETE → 401 + 2001，不写审计、画像不变")
    void deleteWithoutUserIdReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(delete("/profile/me").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(store.transactions).isZero();
        assertThat(store.audits).isEmpty();
        assertThat(store.profileOf(ACCOUNT).getStatus()).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("4.1 越权关闭：opt-out?accountId=他人 → 403 + 2002，画像不被关闭")
    void optOutForeignAccountReturnsForbidden() throws Exception {
        MvcResult result = mvc.perform(self(post("/profile/me/opt-out"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("ENABLED");
        assertThat(store.audits).isEmpty();
        assertThat(store.transactions).isZero();
    }

    @Test
    @DisplayName("4.2 越权删除：DELETE?accountId=他人 → 403 + 2002，画像不被删除")
    void deleteForeignAccountReturnsForbidden() throws Exception {
        MvcResult result = mvc.perform(self(delete("/profile/me"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(store.profileOf(ACCOUNT).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.audits).isEmpty();
        assertThat(store.transactions).isZero();
    }

    @Test
    @DisplayName("4.1 审计写失败：opt-out 整体失败 500 + 5001，auth_status 不被改成 DISABLED（同事务）")
    void optOutRollsBackWhenAuditFails() throws Exception {
        store.failAuditInsert = true;

        MvcResult result = mvc.perform(self(post("/profile/me/opt-out")))
                .andExpect(status().isInternalServerError())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(json(result).get("data").isNull()).isTrue();
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("ENABLED");
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("4.2 审计写失败：DELETE 整体失败 500 + 5001，status 不被改成 DELETED（同事务）")
    void deleteRollsBackWhenAuditFails() throws Exception {
        store.failAuditInsert = true;

        MvcResult result = mvc.perform(self(delete("/profile/me")))
                .andExpect(status().isInternalServerError())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(store.profileOf(ACCOUNT).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.profileOf(ACCOUNT).getDeletedAt()).isNull();
        assertThat(store.audits).isEmpty();
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileStateDao dao) {
        ProfileRightsService rights = new ProfileRightsService(dao, new ProfileAuditIdSource());
        ProfileInternalService internal = new ProfileInternalService(dao);
        return MockMvcBuilders.standaloneSetup(
                        new ProfileRightsController(rights), new InternalProfileController(internal, null))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 统一带上本人身份头与 traceId。 */
    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** 统一带上内部 Token 与 traceId。 */
    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder builder) {
        return builder.header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** 真实内部读 POST（带内部 Token）。 */
    private JsonNode internalRead() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return json(result).path("data");
    }

    private static Profile profile() {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        // 有标签才能证明「关闭/删除后权重被清空」不是因为没有标签
        profile.setTags("[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                + "{\"name\":\"城市\",\"value\":\"石家庄\",\"source\":\"MANUAL\"}]");
        profile.setAuthStatus("ENABLED");
        profile.setOccupation("餐饮经营者");
        profile.setCity("石家庄");
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}