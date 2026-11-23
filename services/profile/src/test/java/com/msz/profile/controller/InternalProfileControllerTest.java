package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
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
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.1 / 6.2 的控制器用例（真实内部读端点，GET + POST 同路径）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link InternalProfileController} + 真实
 * {@link ProfileInternalService} + 内存 {@link InMemoryProfileStateDao} + 真实
 * {@link InternalTokenFilter} + 真实 {@link GlobalExceptionHandler}——鉴权、入参兼容、权重派生与
 * 空画像降级都是端到端可验的。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>6.1 鉴权与入参：缺/错 {@code X-Internal-Token} → 401 + 2001 且不读库；{@code accountId}（GET
 *       query / POST body）与兼容 {@code account_id} 均可用；两者同值放行、异值 → 400 + 1002；
 *       都缺 → 400 + 1001；非十进制 → 400 + 1002；误带他人 {@code X-User-Id} → 403 + 2002；</li>
 *   <li>6.1 权重：{@code weights[]} 元素六字段齐全（camelCase）、{@code source=PROFILE_TAG}、
 *       {@code weight=1.0}、{@code evidence="主动完善：<维度名>"}、{@code confidence}/{@code sampleSize}
 *       为 null（不臆造），同名维度去重、上限 20 条；</li>
 *   <li>6.2 空画像/已删除/关闭 → {@code 200} + {@code weights: []} + {@code personalized=false} +
 *       {@code minorFlag=false} + {@code ageBand=null}（不返回 4xx/5xx）。</li>
 * </ul>
 */
class InternalProfileControllerTest {

    private static final long ACCOUNT = 20260825001L;
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final String TRACE_ID = "g4-internal-5f2b9c1e";
    private static final String INTERNAL_TOKEN = "g4-internal-token";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();
    /** 两个维度的标签快照（证明权重按维度派生，而不是凭空造分）。 */
    private static final String TWO_TAGS =
            "[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                    + "{\"name\":\"城市\",\"value\":\"石家庄\",\"source\":\"MANUAL\"}]";

    private InMemoryProfileStateDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        mvc = mvcOf(store);
        store.seedProfile(profileOf(TWO_TAGS, "ENABLED", "ACTIVE"));
        // 标签来源 BEHAVIOR 必须有实时授权行才算「已授权」（授权行 > 快照 > 协议默认）
        store.seedAuth(auth("BEHAVIOR", true));
    }

    // ------------------------------------------------------------- 6.1 GET 契约

    @Test
    @DisplayName("6.1 GET /profile/internal/profile：200 + 只有 minorFlag=false + ageBand=null 两个字段（design D4）")
    void getReturnsMinorFlagAndAgeBand() throws Exception {
        MvcResult result = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(data.path("minorFlag").isBoolean()).isTrue();
        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.has("ageBand")).isTrue();
        assertThat(data.path("ageBand").isNull()).as("ACC 无出生日期 → 未知，不臆造").isTrue();
        // GET 的契约 required 只有两项；权重与开关只由同路径 POST 返回
        assertThat(fieldNames(data)).containsExactlyInAnyOrder("minorFlag", "ageBand");
    }

    // ------------------------------------------------------------- 6.1 POST 权重

    @Test
    @DisplayName("6.1 POST 权重：每标签一条 {factorCode, weight=1.0, source=PROFILE_TAG, confidence=null, sampleSize=null, evidence}")
    void postDerivesNeutralWeightsFromTags() throws Exception {
        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.path("ageBand").isNull()).isTrue();
        assertThat(data.path("personalized").asBoolean()).isTrue();

        JsonNode weights = data.path("weights");
        assertThat(weights).hasSize(2);

        JsonNode first = weights.get(0);
        assertThat(first.path("factorCode").asText()).isEqualTo("品类偏好");
        assertThat(first.path("weight").isNumber()).isTrue();
        assertThat(first.path("weight").asDouble()).isEqualTo(1.0);
        assertThat(first.path("source").asText()).isEqualTo("PROFILE_TAG");
        assertThat(first.has("confidence")).as("六字段必须齐全（可为 null）").isTrue();
        assertThat(first.path("confidence").isNull()).isTrue();
        assertThat(first.has("sampleSize")).isTrue();
        assertThat(first.path("sampleSize").isNull()).isTrue();
        assertThat(first.path("evidence").isTextual()).as("evidence 必须是字符串").isTrue();
        assertThat(first.path("evidence").asText()).isEqualTo("主动完善：品类偏好");

        assertThat(weights.get(1).path("factorCode").asText()).isEqualTo("城市");
        assertThat(weights.get(1).path("evidence").asText()).isEqualTo("主动完善：城市");
    }

    @Test
    @DisplayName("6.1 同名标签维度去重：重复维度只产出一条权重")
    void postDeduplicatesSameDimension() throws Exception {
        store.seedProfile(profileOf(
                "[{\"name\":\"品类偏好\",\"source\":\"BEHAVIOR\"},"
                        + "{\"name\":\"品类偏好\",\"source\":\"REVIEW\"}]", "ENABLED", "ACTIVE"));
        // 两个来源都要实时授权，否则标签在授权过滤阶段就被丢弃（无法验证「同名去重」）
        store.seedAuth(auth("BEHAVIOR", true));
        store.seedAuth(auth("REVIEW", true));

        JsonNode weights = postRead("{\"accountId\":\"" + ACCOUNT + "\"}").path("weights");

        assertThat(weights).hasSize(1);
        assertThat(weights.get(0).path("factorCode").asText()).isEqualTo("品类偏好");
    }

    @Test
    @DisplayName("6.1 weights 上限 20 条：25 个维度只返回前 20 条")
    void postTruncatesWeightsToTwenty() throws Exception {
        StringBuilder tags = new StringBuilder("[");
        for (int i = 1; i <= 25; i++) {
            if (i > 1) {
                tags.append(',');
            }
            tags.append("{\"name\":\"维度").append(i).append("\",\"source\":\"MANUAL\"}");
        }
        tags.append(']');
        store.seedProfile(profileOf(tags.toString(), "ENABLED", "ACTIVE"));

        JsonNode weights = postRead("{\"accountId\":\"" + ACCOUNT + "\"}").path("weights");

        assertThat(weights).hasSize(20);
        assertThat(weights.get(0).path("factorCode").asText()).isEqualTo("维度1");
        assertThat(weights.get(19).path("factorCode").asText()).isEqualTo("维度20");
    }

    @Test
    @DisplayName("B1 撤回 BEHAVIOR 授权后：内部读 weights[] 不再含该来源标签（MANUAL 标签仍在）")
    void revokedSourceTagsDisappearFromInternalWeights() throws Exception {
        store.seedAuth(auth("BEHAVIOR", false));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        JsonNode weights = data.path("weights");
        assertThat(weights).hasSize(1);
        assertThat(weights.get(0).path("factorCode").asText())
                .as("品类偏好来源 BEHAVIOR 已撤回，不得进入内部读权重")
                .isEqualTo("城市");
        assertThat(data.path("personalized").asBoolean()).as("仍有 MANUAL 来源权重").isTrue();
    }

    @Test
    @DisplayName("B1 重新授权 BEHAVIOR 后：内部读 weights[] 恢复该来源标签")
    void reauthorizedSourceTagsReturnToInternalWeights() throws Exception {
        store.seedAuth(auth("BEHAVIOR", false));
        assertThat(postRead("{\"accountId\":\"" + ACCOUNT + "\"}").path("weights")).hasSize(1);

        store.seedAuth(auth("BEHAVIOR", true));

        JsonNode weights = postRead("{\"accountId\":\"" + ACCOUNT + "\"}").path("weights");
        assertThat(weights).hasSize(2);
        assertThat(weights.get(0).path("factorCode").asText()).isEqualTo("品类偏好");
        assertThat(weights.get(1).path("factorCode").asText()).isEqualTo("城市");
    }

    // ------------------------------------------------------- 6.1 入参兼容（R2）

    @Test
    @DisplayName("6.1 兼容入参 account_id：GET query 与 POST body 都接受（ASSIST 现状）")
    void snakeCaseAliasAcceptedForGetAndPost() throws Exception {
        MvcResult getResult = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("account_id", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(json(getResult).path("data").path("minorFlag").asBoolean()).isFalse();

        JsonNode postData = postRead("{\"account_id\":\"" + ACCOUNT + "\"}");
        assertThat(postData.path("weights")).hasSize(2);
    }

    @Test
    @DisplayName("6.1 accountId 与 account_id 同值：放行 200")
    void bothAliasesWithSameValueAccepted() throws Exception {
        MvcResult result = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT))
                        .param("account_id", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(json(result).path("data").has("minorFlag")).isTrue();

        JsonNode postData = postRead("{\"accountId\":\"" + ACCOUNT + "\",\"account_id\":\""
                + ACCOUNT + "\"}");
        assertThat(postData.path("weights")).hasSize(2);
    }

    @Test
    @DisplayName("6.1 accountId 与 account_id 异值：400 + 1002（GET 与 POST 各一条）")
    void conflictingAliasesRejected() throws Exception {
        MvcResult getResult = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT))
                        .param("account_id", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(getResult).get("code").asInt()).isEqualTo(ErrorCode.PARAM_FORMAT);

        MvcResult postResult = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\",\"account_id\":\""
                                + OTHER_ACCOUNT + "\"}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(postResult).get("code").asInt()).isEqualTo(ErrorCode.PARAM_FORMAT);
    }

    @Test
    @DisplayName("6.1 两个入参都缺：GET 无 query、POST 空体 → 400 + 1001")
    void missingAccountRejected() throws Exception {
        MvcResult getResult = mvc.perform(internal(get("/profile/internal/profile")))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(getResult).get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);

        MvcResult postResult = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(postResult).get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);
    }

    @Test
    @DisplayName("6.1 账户号非十进制：POST → 400 + 1002，且不读库")
    void invalidAccountRejected() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"not-a-number\"}"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(store.reads).isZero();
    }

    @Test
    @DisplayName("6.1 API 口径 acc_ 前缀账户号可解析（er.md §6.1）")
    void accPrefixAccountAccepted() throws Exception {
        // 用 POST 断言：能取到该账户的标签权重，说明 acc_ 前缀被正确解析成库内 bigint
        JsonNode data = postRead("{\"accountId\":\"acc_" + ACCOUNT + "\"}");
        assertThat(data.path("weights")).hasSize(2);
    }

    // ------------------------------------------------------------ 6.1 鉴权与越权

    @Test
    @DisplayName("6.1 缺 X-Internal-Token → 401 + 2001，且不读库（过滤器直接拦截）")
    void missingTokenRejected() throws Exception {
        // 用 POST（有 token 时会读画像）来证明拦截发生在读库之前
        MvcResult result = mvc.perform(post("/profile/internal/profile")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}")
                        .header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(json(result).get("data").isNull()).isTrue();
        assertThat(store.reads).isZero();
    }

    @Test
    @DisplayName("6.1 错误 X-Internal-Token → 401 + 2001")
    void wrongTokenRejected() throws Exception {
        MvcResult result = mvc.perform(post("/profile/internal/profile")
                        .header(InternalTokenFilter.HEADER_NAME, "wrong-token")
                        .header(TraceId.HEADER_NAME, TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(store.reads).isZero();
    }

    @Test
    @DisplayName("6.1 越权账号访问：内部请求误带他人 X-User-Id → 403 + 2002")
    void foreignUserHeaderRejected() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}")
                        .header(ProfileIdentity.USER_ID_HEADER, Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
    }

    // ----------------------------------------------------- 6.2 空画像 / 降级（R4）

    @Test
    @DisplayName("6.2 从未产生画像的账户：200 + weights[] + personalized=false + 未知年龄，不返回 5xx")
    void emptyProfileReturns200WithEmptyWeights() throws Exception {
        JsonNode data = postRead("{\"accountId\":\"20260825999\"}");

        assertThat(data.path("weights").isArray()).isTrue();
        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.path("ageBand").isNull()).isTrue();
    }

    @Test
    @DisplayName("6.2 已删除画像即便有标签：weights=[] + personalized=false（R4）")
    void deletedProfileDegrades() throws Exception {
        store.seedProfile(profileOf(TWO_TAGS, "ENABLED", "DELETED"));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.path("ageBand").isNull()).isTrue();
    }

    @Test
    @DisplayName("6.2 关闭个性化即便有标签：weights=[] + personalized=false（R4）")
    void disabledProfileDegrades() throws Exception {
        store.seedProfile(profileOf(TWO_TAGS, "DISABLED", "ACTIVE"));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("6.2 有画像但无标签：weights=[] → personalized=false（R4：权重非空才个性化）")
    void activeProfileWithoutTagsIsNotPersonalized() throws Exception {
        store.seedProfile(profileOf(null, "ENABLED", "ACTIVE"));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.path("ageBand").isNull()).isTrue();
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileStateDao dao) {
        ProfileInternalService internal = new ProfileInternalService(dao);
        return MockMvcBuilders.standaloneSetup(new InternalProfileController(internal, null))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 统一带上内部 Token 与 traceId。 */
    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder builder) {
        return builder.header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** 真实内部读 POST，返回 {@code data}。 */
    private JsonNode postRead(String body) throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn();
        return json(result).path("data");
    }

    private static Profile profileOf(String tags, String authStatus, String status) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags(tags);
        profile.setAuthStatus(authStatus);
        profile.setStatus(status);
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileAuth auth(String sourceType, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(Math.abs(sourceType.hashCode()) + 1L);
        auth.setAccountId(ACCOUNT);
        auth.setSourceType(sourceType);
        auth.setAuthorized(authorized);
        auth.setCreatedAt(T0);
        auth.setUpdatedAt(T0);
        return auth;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 一层 JSON 对象的字段名集合（顺序不敏感）。 */
    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new LinkedHashSet<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }
}