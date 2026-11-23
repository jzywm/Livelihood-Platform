package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.HabitRightsService;
import com.msz.profile.application.profile.InMemoryProfileDao;
import com.msz.profile.application.profile.ProfileMeService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 3.1 / 3.2 / 3.3 的控制器用例（真实 {@code /profile/me} 端点，不再用 ProbeController）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileMeController} +
 * 真实 {@link ProfileMeService} + 内存 {@link InMemoryProfileDao}（不连 MySQL，design D10）+
 * 真实 {@link GlobalExceptionHandler}（错误矩阵走真实映射）。因此 HTTP 状态、业务码、信封五键、
 * 审计写入、事务次数都是端到端可验的。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>3.1 查看：脱敏标签（密文形态不回显）、六类来源与授权状态（实时授权行优先）、个性化开关、
 *       主动完善自述、更新时间；响应不含密文与账户号；写一条 {@code VIEW} 审计；读与审计同一次事务；</li>
 *   <li>3.2 主动完善：PUT 返回 {@code {status: UPDATED, updatedAt}}、写一条 {@code UPDATE} 审计、
 *       且<b>立即可查</b>（随后 GET 拿到新的兴趣 / 职业 / 城市）；更新不清空标签快照；</li>
 *   <li>3.3 越权与未登录：缺 {@code X-User-Id} → 401 + 2001；query {@code accountId} 指向他人 →
 *       403 + 2002（GET 与 PUT 各一条），且两种情况都<b>不产生</b>读事务与审计；</li>
 *   <li>审计写入失败 → 500 + 5001（design D5「审计与状态变更同事务」，不出现「看过了但没留痕」）。</li>
 * </ul>
 */
class ProfileMeControllerTest {

    /** 本人账户号（ACC {@code account_id}，十进制字符串形态即 {@code X-User-Id}）。 */
    private static final long ACCOUNT = 20260825001L;
    /** 他人账户号（越权用例）。 */
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final String TRACE_ID = "g3-me-5f2b9c1e";
    /** 库内密文的形状（{@code AesGcmCipher}: keyId:base64(iv):base64(ct)），绝不能出现在响应里。 */
    private static final String CIPHERTEXT = "k1:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBB";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileDao();
        mvc = mvcOf(store);
        store.seedProfile(profile());
        store.seedAuth(auth(ACCOUNT, "BEHAVIOR", true));
        store.seedAuth(auth(ACCOUNT, "REVIEW", false));
    }

    // ---------------------------------------------------------------- 3.1 查看

    @Test
    @DisplayName("3.1 GET /profile/me：脱敏标签 + 六类来源 + 开关 + 自述 + 更新时间，响应无密文无账户号，写一条 VIEW 审计")
    void viewReturnsMaskedProfileAndWritesViewAudit() throws Exception {
        MvcResult result = mvc.perform(me(get("/profile/me"))).andExpect(status().isOk()).andReturn();
        String body = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode json = JSON.readTree(body);
        JsonNode data = json.path("data");

        // 统一信封
        assertThat(json.get("code").asInt()).isZero();
        assertThat(json.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.OK));
        assertThat(json.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(json.get("timestamp").asText()).isNotEmpty();

        // 脱敏标签：维度保留、密文形态的值置 null
        JsonNode tags = data.path("tags");
        assertThat(tags).hasSize(2);
        assertThat(tags.get(0).path("name").asText()).isEqualTo("品类偏好");
        assertThat(tags.get(0).path("value").asText()).isEqualTo("农资/食材");
        assertThat(tags.get(0).path("source").asText()).isEqualTo("BEHAVIOR");
        assertThat(tags.get(1).path("name").asText()).isEqualTo("年龄段");
        assertThat(tags.get(1).path("value").isNull()).as("密文形态的标签值必须置 null").isTrue();

        // 六类来源恒六行，顺序固定；实时授权行优先于快照
        JsonNode sources = data.path("sources");
        assertThat(sources).hasSize(6);
        assertThat(sourceNames(sources)).containsExactly(
                "REALNAME", "RESUME", "BEHAVIOR", "REVIEW", "PURCHASE", "MANUAL");
        assertThat(sources.get(2).path("authorized").asBoolean()).as("BEHAVIOR 以 profile_auth 为准").isTrue();
        assertThat(sources.get(2).path("collectedAt").asText()).isEqualTo("2026-09-01T10:00:00Z");
        assertThat(sources.get(3).path("authorized").asBoolean()).as("REVIEW 已撤回").isFalse();
        assertThat(sources.get(4).path("authorized").asBoolean()).as("PURCHASE 在 M1 未授权").isFalse();
        assertThat(sources.get(0).path("authorized").asBoolean()).as("REALNAME 按注册协议").isTrue();
        assertThat(sources.get(5).path("authorized").asBoolean()).as("MANUAL 为自愿自述").isTrue();

        // 开关 / 自述 / 更新时间
        assertThat(data.path("authStatus").asText()).isEqualTo("ENABLED");
        assertThat(data.path("interests")).hasSize(1);
        assertThat(data.path("interests").get(0).asText()).isEqualTo("有机食材");
        assertThat(data.path("occupation").asText()).isEqualTo("餐饮经营者");
        assertThat(data.path("city").asText()).isEqualTo("石家庄");
        assertThat(data.path("updatedAt").asText()).isEqualTo("2026-09-01T10:00:00Z");

        // 响应无密文、无账户号（跨账号标识）
        assertThat(body).doesNotContain(CIPHERTEXT).doesNotContain("k1:")
                .doesNotContain(Long.toString(ACCOUNT)).doesNotContain("accountId");

        // 审计新增一条：VIEW
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("VIEW");
        assertThat(store.audits.get(0).getAccountId()).isEqualTo(ACCOUNT);
        assertThat(store.audits.get(0).getAuditId()).isPositive();
        assertThat(store.audits.get(0).getCreatedAt()).isNotNull();
        assertThat(store.audits.get(0).getDetail()).isEqualTo("查看画像");
        // 读与审计在同一事务内完成
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("B1 撤回 BEHAVIOR 授权后：GET /profile/me 的 tags 不再含该来源标签（REALNAME 标签仍在）")
    void revokedSourceTagsDisappearFromMe() throws Exception {
        store.seedAuth(auth(ACCOUNT, "BEHAVIOR", false));

        MvcResult result = mvc.perform(me(get("/profile/me"))).andExpect(status().isOk()).andReturn();
        JsonNode tags = json(result).path("data").path("tags");

        assertThat(tags).hasSize(1);
        assertThat(tags.get(0).path("name").asText())
                .as("品类偏好来源 BEHAVIOR 已撤回，不得再回显")
                .isEqualTo("年龄段");
        assertThat(tags.get(0).path("source").asText()).isEqualTo("REALNAME");
    }

    @Test
    @DisplayName("3.1 无画像行时仍返回 200：空标签、六类来源默认口径、ENABLED、updatedAt 为 null，并写 VIEW 审计")
    void viewWithoutProfileRowReturnsDefaultsAndStillAudits() throws Exception {
        InMemoryProfileDao empty = new InMemoryProfileDao();
        MockMvc emptyMvc = mvcOf(empty);

        MvcResult result = emptyMvc.perform(me(get("/profile/me"))).andExpect(status().isOk()).andReturn();
        JsonNode data = json(result).path("data");

        assertThat(data.path("tags")).isEmpty();
        assertThat(data.path("sources")).hasSize(6);
        assertThat(data.path("authStatus").asText()).isEqualTo("ENABLED");
        assertThat(data.path("interests")).isEmpty();
        assertThat(data.path("occupation").isNull()).isTrue();
        assertThat(data.path("city").isNull()).isTrue();
        assertThat(data.path("updatedAt").isNull()).isTrue();
        assertThat(empty.audits).hasSize(1);
        assertThat(empty.audits.get(0).getAction()).isEqualTo("VIEW");
    }

    @Test
    @DisplayName("3.1 审计写入失败 → 整体失败 500 + 5001（design D5 同事务，不回半成功的 200）")
    void viewFailsWhenAuditWriteFails() throws Exception {
        store.failAuditInsert = true;

        MvcResult result = mvc.perform(me(get("/profile/me")))
                .andExpect(status().isInternalServerError())
                .andReturn();
        JsonNode body = json(result);

        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(store.audits).isEmpty();
    }

    // ------------------------------------------------------------ 3.2 主动完善

    @Test
    @DisplayName("3.2 PUT /profile/me：返回 UPDATED + updatedAt、写一条 UPDATE 审计，随后 GET 立即取到新自述")
    void putUpdatesSelfDescriptionAndIsImmediatelyVisible() throws Exception {
        String payload = "{\"interests\":[\"有机食材\",\"茶饮\"],\"occupation\":\"茶馆老板\",\"city\":\"保定\"}";

        MvcResult put = mvc.perform(me(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.status").value("UPDATED"))
                .andExpect(jsonPath("$.data.updatedAt").isNotEmpty())
                .andReturn();
        assertThat(json(put).path("data").has("tags")).as("PUT 不内联画像视图").isFalse();

        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("UPDATE");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("修改主动完善信息");
        // 标签快照不被主动完善清空（updateProfile 整列写回 tags）
        assertThat(store.profileOf(ACCOUNT).getTags()).contains("品类偏好");

        // 修改后立即可查：真实 GET /profile/me
        MvcResult get = mvc.perform(me(get("/profile/me"))).andExpect(status().isOk()).andReturn();
        JsonNode data = json(get).path("data");
        assertThat(data.path("occupation").asText()).isEqualTo("茶馆老板");
        assertThat(data.path("city").asText()).isEqualTo("保定");
        assertThat(data.path("interests")).hasSize(2);
        assertThat(data.path("interests").get(0).asText()).isEqualTo("有机食材");
        assertThat(data.path("interests").get(1).asText()).isEqualTo("茶饮");
        // GET 自己又留一条 VIEW 审计
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits.get(1).getAction()).isEqualTo("VIEW");
    }

    @Test
    @DisplayName("3.2 PUT 只提供一项时其余自述保持不变，且返回 200")
    void putKeepsAbsentFieldsUnchanged() throws Exception {
        MvcResult result = mvc.perform(me(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"city\":\"邯郸\"}"))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(result).path("data").path("status").asText()).isEqualTo("UPDATED");
        assertThat(store.profileOf(ACCOUNT).getCity()).isEqualTo("邯郸");
        assertThat(store.profileOf(ACCOUNT).getOccupation()).isEqualTo("餐饮经营者");
        assertThat(store.profileOf(ACCOUNT).getInterests()).isEqualTo("[\"有机食材\"]");
    }

    @Test
    @DisplayName("3.2 PUT 三项全空 → 400 + 1001，不写审计")
    void putWithoutAnyFieldRejected() throws Exception {
        MvcResult result = mvc.perform(me(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("3.2 PUT 自述超长 → 400 + 1003，不写审计")
    void putRejectsOversizedCity() throws Exception {
        String city = "甲".repeat(51);
        MvcResult result = mvc.perform(me(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"city\":\"" + city + "\"}"))
                .andExpect(status().isBadRequest())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(store.audits).isEmpty();
    }

    // --------------------------------------------------------- 3.3 越权与未登录

    @Test
    @DisplayName("3.3 未登录：GET /profile/me 缺 X-User-Id → 401 + 2001，不读库不写审计")
    void viewWithoutUserIdHeaderReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(get("/profile/me").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();
        JsonNode body = json(result);

        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.UNAUTHORIZED));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(store.transactions).as("fail-closed：未登录不产生读事务").isZero();
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("3.3 跨账号查看：GET /profile/me?accountId=他人 → 403 + 2002，不读库不写审计")
    void viewForeignAccountIdReturnsForbidden() throws Exception {
        MvcResult result = mvc.perform(me(get("/profile/me"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();
        JsonNode body = json(result);

        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.FORBIDDEN));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(store.transactions).isZero();
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("3.3 跨账号修改：PUT /profile/me?accountId=他人 → 403 + 2002，画像不被修改")
    void putForeignAccountIdReturnsForbidden() throws Exception {
        MvcResult result = mvc.perform(me(put("/profile/me"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"city\":\"保定\"}"))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(store.profileOf(ACCOUNT).getCity()).isEqualTo("石家庄");
        assertThat(store.transactions).isZero();
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("3.3 本人显式带 accountId（与 X-User-Id 相同）→ 正常 200")
    void viewOwnAccountIdPassesSelfCheck() throws Exception {
        MvcResult result = mvc.perform(me(get("/profile/me"))
                        .param("accountId", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isZero();
        assertThat(store.audits).hasSize(1);
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileDao dao) {
        ProfileMeService service = new ProfileMeService(dao, new ProfileAuditIdSource());
        // 任务 4.1 / 4.2：同一控制器新增了 habits 两个端点，这里注入默认（非未成年）端口的真实用例
        HabitRightsService habits = new HabitRightsService(dao, new ProfileAuditIdSource(), accountId -> false);
        return MockMvcBuilders.standaloneSetup(new ProfileMeController(service, habits))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 统一带上身份头与 traceId。 */
    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder me(
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static Profile profile() {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags("[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                + "{\"name\":\"年龄段\",\"value\":\"" + CIPHERTEXT + "\",\"source\":\"REALNAME\"}]");
        // 快照里 BEHAVIOR 写着未授权（用于证明实时授权行优先）
        profile.setSources("[{\"source\":\"BEHAVIOR\",\"authorized\":false,"
                + "\"collectedAt\":\"2026-09-01T10:00:00Z\"}]");
        profile.setAuthStatus("ENABLED");
        profile.setInterests("[\"有机食材\"]");
        profile.setOccupation("餐饮经营者");
        profile.setCity("石家庄");
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileAuth auth(long accountId, String sourceType, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(Math.abs((accountId + sourceType.hashCode()) % 1_000_000L) + 1L);
        auth.setAccountId(accountId);
        auth.setSourceType(sourceType);
        auth.setAuthorized(authorized);
        return auth;
    }

    private static List<String> sourceNames(JsonNode sources) {
        java.util.List<String> names = new java.util.ArrayList<>(sources.size());
        for (JsonNode source : sources) {
            names.add(source.path("source").asText());
        }
        return names;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}