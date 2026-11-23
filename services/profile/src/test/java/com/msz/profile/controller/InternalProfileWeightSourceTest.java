package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.InMemoryProfileStateDao;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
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
 * 任务 5.1 / 5.2 的端点用例：内部读 {@code weights[]} 的三类来源、排序 / 截断、关闭个性化与状态过滤。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link InternalProfileController} + 真实
 * {@link ProfileInternalService} + 内存 {@link InMemoryProfileStateDao}（含习惯两张表替身）+
 * 真实 {@link InternalTokenFilter}——三源投影、个性化判据与状态过滤都是端到端可验的。</p>
 *
 * <p><b>覆盖点（父 agent 裁决 R6）</b></p>
 * <ul>
 *   <li>① 三类来源同时返回：同一账户同时有标签权重 + {@code profile_habit} + {@code profile_habit_factor}，
 *       断言 {@code PROFILE_TAG} / {@code HABIT} / {@code HABIT_FACTOR} 都出现、按 {@code weight} 降序、
 *       总条数 ≤ 20；</li>
 *   <li>③ 关闭个性化：{@code 200} + {@code weights: []} + {@code personalized=false}，
 *       <b>三个来源一律不返回</b>（含 {@code PROFILE_TAG}，spec「关闭个性化后来源为空」）；</li>
 *   <li>④ {@code DISABLED} / {@code DELETED} 的习惯与因素行不出现（R4 纵深防御）。</li>
 * </ul>
 *
 * <p>②（超 20 条截断掉最小权重）与 ⑤（{@code evidence} 字符串 / {@code confidence}、{@code sampleSize}
 * 可为 null）在 {@code InternalWeightProjectionTest} 里直接对投影层断言，避免端点夹具塞 27 条数据。</p>
 */
class InternalProfileWeightSourceTest {

    private static final long ACCOUNT = 20260825001L;
    private static final String TRACE_ID = "g16-weights-5f2b9c1e";
    private static final String INTERNAL_TOKEN = "g16-internal-token";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-11-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();

    /** 两个维度的标签快照（证明 {@code PROFILE_TAG} 来源仍在）。 */
    private static final String TWO_TAGS =
            "[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                    + "{\"name\":\"城市\",\"value\":\"石家庄\",\"source\":\"MANUAL\"}]";

    /** 附录 {@code weights[]} 元素的 required 六项（camelCase）。 */
    private static final Set<String> WEIGHT_FIELDS = new LinkedHashSet<>(List.of(
            "factorCode", "weight", "source", "confidence", "sampleSize", "evidence"));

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

    // --------------------------------------------------- ① 三类来源同时返回

    @Test
    @DisplayName("5.1 三类来源同时返回：PROFILE_TAG + HABIT + HABIT_FACTOR 按 weight 降序、总数 ≤20")
    void threeSourcesReturnedTogetherSortedByWeightDesc() throws Exception {
        store.habitTables().seedHabit(habitOf("ACTIVE", "CATEGORY_PREF", "CAT_FOOD_GRAIN",
                "0.90", "0.80", 30, "[{\"summary\":\"近 90 天 8 次食材类浏览\"}]"));
        store.habitTables().seedHabit(habitOf("ACTIVE", "PRICE_BAND", "LOW", "0.40", "0.60", 12, null));
        store.habitTables().seedFactor(factorOf("ACTIVE", "PRICE", "0.75", "0.70", 120,
                "[{\"summary\":\"近 90 天 12 次比价\"}]"));
        store.habitTables().seedFactor(factorOf("ACTIVE", "TRACE", "0.25", "0.50", 25, null));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("personalized").asBoolean()).isTrue();
        JsonNode weights = data.path("weights");
        assertThat(weights.size()).as("契约上限 20 条").isLessThanOrEqualTo(20);
        assertThat(weights).hasSize(6);

        Set<String> sources = new LinkedHashSet<>();
        List<Double> ordered = new ArrayList<>();
        for (JsonNode weight : weights) {
            sources.add(weight.path("source").asText());
            ordered.add(weight.path("weight").asDouble());
            assertThat(fieldNames(weight)).as("每条权重都是契约六字段").isEqualTo(WEIGHT_FIELDS);
            assertThat(weight.path("evidence").isTextual()).as("evidence 必须是字符串").isTrue();
        }
        assertThat(sources).containsExactlyInAnyOrder("PROFILE_TAG", "HABIT", "HABIT_FACTOR");
        assertThat(ordered).as("合并后按 weight 降序（不是按来源分组）")
                .containsExactly(1.0, 1.0, 0.90, 0.75, 0.40, 0.25);

        JsonNode habitWeight = weights.get(2);
        assertThat(habitWeight.path("factorCode").asText()).isEqualTo("CATEGORY_PREF");
        assertThat(habitWeight.path("source").asText()).isEqualTo("HABIT");
        assertThat(habitWeight.path("evidence").asText()).isEqualTo("近 90 天 8 次食材类浏览");
        assertThat(habitWeight.path("confidence").asDouble()).isEqualTo(0.80);
        assertThat(habitWeight.path("sampleSize").asInt()).isEqualTo(30);

        JsonNode factorWeight = weights.get(3);
        assertThat(factorWeight.path("factorCode").asText()).isEqualTo("PRICE");
        assertThat(factorWeight.path("source").asText()).isEqualTo("HABIT_FACTOR");
        assertThat(factorWeight.path("evidence").asText()).isEqualTo("近 90 天 12 次比价");
        assertThat(factorWeight.path("sampleSize").asInt()).isEqualTo(120);
    }

    @Test
    @DisplayName("5.1 只有习惯与因素、没有标签：两类来源仍返回，personalized=true（不按来源分组）")
    void habitsOnlyStillReturnWeights() throws Exception {
        store.seedProfile(profileOf(null, "ENABLED", "ACTIVE"));
        store.habitTables().seedHabit(habitOf("ACTIVE", "CATEGORY_PREF", "CAT_FOOD_GRAIN",
                "0.90", "0.80", 30, null));
        store.habitTables().seedFactor(factorOf("ACTIVE", "PRICE", "0.75", "0.70", 120, null));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("personalized").asBoolean()).isTrue();
        assertThat(data.path("weights")).extracting(node -> node.path("source").asText())
                .containsExactly("HABIT", "HABIT_FACTOR");
    }

    // --------------------------------------------- ③ 关闭个性化 → 空权重

    @Test
    @DisplayName("5.2 关闭个性化：200 + weights=[] + personalized=false，三个来源一律不返回")
    void disabledPersonalizationReturnsEmptyWeights() throws Exception {
        store.seedProfile(profileOf(TWO_TAGS, "DISABLED", "ACTIVE"));
        // 纵深：库里仍留着上次结论（DISABLED 行），但关闭个性化后不得返回
        store.habitTables().seedHabit(habitOf("DISABLED", "CATEGORY_PREF", "CAT_FOOD_GRAIN",
                "0.90", "0.80", 30, null));
        store.habitTables().seedFactor(factorOf("DISABLED", "PRICE", "0.75", "0.70", 120, null));

        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.personalized").value(false))
                .andExpect(jsonPath("$.data.weights").isArray())
                .andExpect(jsonPath("$.data.weights").isEmpty())
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(data.path("weights")).as("关闭个性化后不返回任何来源的历史权重（含 PROFILE_TAG）").isEmpty();
        assertThat(data.path("minorFlag").asBoolean()).isFalse();
        assertThat(data.path("ageBand").isNull()).isTrue();
    }

    @Test
    @DisplayName("5.2 删除画像：200 + weights=[] + personalized=false（习惯/因素联动删除后同样为空）")
    void deletedProfileReturnsEmptyWeights() throws Exception {
        store.seedProfile(profileOf(TWO_TAGS, "ENABLED", "DELETED"));
        store.habitTables().seedHabit(habitOf("DELETED", "CATEGORY_PREF", "CAT_FOOD_GRAIN",
                "0.90", "0.80", 30, null));

        JsonNode data = postRead("{\"accountId\":\"" + ACCOUNT + "\"}");

        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
    }

    // ----------------------------------- ④ DISABLED / DELETED 行不进入投影

    @Test
    @DisplayName("5.1 R4：DISABLED / DELETED 的习惯与因素行不出现在 weights[]，ACTIVE 行保留")
    void disabledAndDeletedRowsAreNotProjected() throws Exception {
        store.seedProfile(profileOf(null, "ENABLED", "ACTIVE"));
        store.habitTables().seedHabit(habitOf("ACTIVE", "CATEGORY_PREF", "CAT_FOOD_GRAIN",
                "0.90", "0.80", 30, null));
        store.habitTables().seedHabit(habitOf("DISABLED", "PRICE_BAND", "LOW", "0.80", "0.70", 20, null));
        store.habitTables().seedHabit(habitOf("DELETED", "TIME_WINDOW", "MORNING", "0.70", "0.60", 10, null));
        store.habitTables().seedFactor(factorOf("ACTIVE", "PRICE", "0.75", "0.70", 120, null));
        store.habitTables().seedFactor(factorOf("DISABLED", "TRACE", "0.65", "0.60", 60, null));
        store.habitTables().seedFactor(factorOf("DELETED", "CREDIT", "0.55", "0.50", 30, null));

        JsonNode weights = postRead("{\"accountId\":\"" + ACCOUNT + "\"}").path("weights");

        List<String> factorCodes = new ArrayList<>();
        weights.forEach(weight -> factorCodes.add(weight.path("factorCode").asText()));
        assertThat(factorCodes).as("只有 ACTIVE 行进入投影").containsExactly("CATEGORY_PREF", "PRICE");
        assertThat(factorCodes).doesNotContain("PRICE_BAND", "TIME_WINDOW", "TRACE", "CREDIT");
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileStateDao dao) {
        return MockMvcBuilders.standaloneSetup(
                        new InternalProfileController(new ProfileInternalService(dao), null))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder builder) {
        return builder.header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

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

    private static ProfileHabit habitOf(String status, String habitType, String topicKey, String weight,
                                        String confidence, int sampleCount, String evidence) {
        ProfileHabit habit = new ProfileHabit();
        habit.setHabitId("hab_" + habitType.toLowerCase(java.util.Locale.ROOT));
        habit.setAccountId(ACCOUNT);
        habit.setHabitType(habitType);
        habit.setTopicKey(topicKey);
        habit.setWeight(new BigDecimal(weight));
        habit.setConfidence(confidence == null ? null : new BigDecimal(confidence));
        habit.setSampleCount(sampleCount);
        habit.setSampleSource("BEHAVIOR");
        habit.setEvidence(evidence);
        habit.setStatus(status);
        habit.setFirstSeenAt(T0);
        habit.setLastSeenAt(T0);
        habit.setUpdatedAt(T0);
        return habit;
    }

    private static ProfileHabitFactor factorOf(String status, String factorCode, String weight,
                                               String confidence, int sampleCount, String evidence) {
        ProfileHabitFactor factor = new ProfileHabitFactor();
        factor.setFactorId("fac_" + factorCode.toLowerCase(java.util.Locale.ROOT));
        factor.setAccountId(ACCOUNT);
        factor.setFactorCode(factorCode);
        factor.setWeight(new BigDecimal(weight));
        factor.setConfidence(confidence == null ? null : new BigDecimal(confidence));
        factor.setSampleCount(sampleCount);
        factor.setEvidence(evidence);
        factor.setStatus(status);
        factor.setLastEvidenceAt(T0);
        factor.setUpdatedAt(T0);
        return factor;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 一层 JSON 对象的字段名集合（顺序不敏感）。 */
    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new LinkedHashSet<>();
        Iterator<String> iterator = node.fieldNames();
        iterator.forEachRemaining(names::add);
        return names;
    }
}