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
import com.msz.profile.application.profile.HabitRightsService;
import com.msz.profile.application.profile.InMemoryProfileStateDao;
import com.msz.profile.application.profile.ProfileMeService;
import com.msz.profile.application.profile.ProfileRightsService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 4.1 / 4.2 / 4.3 的控制器用例：真实 {@code GET|DELETE /profile/me/habits} 端点。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileMeController} / {@code ProfileRightsController}
 * + 真实应用层（{@link HabitRightsService} / {@link ProfileMeService} / {@link ProfileRightsService}）+
 * 内存 {@link InMemoryProfileStateDao}（不连 MySQL，design D9）+ 真实 {@code GlobalExceptionHandler}。
 * 因此响应字段、审计动作/明细、事务次数、库内状态与清理期限都是端到端可验的。</p>
 *
 * <p><b>覆盖的 spec Scenario</b>：查看习惯写审计、清除后列表为空、删除画像联动习惯、
 * 未成年人返回空；另覆盖关闭个性化后 {@code personalized=false} 且仍返回上次结论（R4）。</p>
 */
class ProfileHabitsControllerTest {

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;
    /** 他人账户号（越权用例）。 */
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final String TRACE_ID = "g15-habits-5f2b9c1e";
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final String HABIT_TYPE = "CATEGORY_PREF";
    private static final String TOPIC_KEY = "CAT_FOOD_GRAIN";
    private static final String FACTOR_CODE = "PRICE";
    private static final String HABIT_ID = "hab_8f7e6d5c4b3a2910abcdef012345";
    private static final String FACTOR_ID = "fac_3a2b1c0d9e8f7766554433221100";
    private static final LocalDateTime COMPUTED_AT = LocalDateTime.parse("2026-09-16T02:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileStateDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        mvc = mvcOf(store, false);
        store.seedProfile(profile("ENABLED", "ACTIVE"));
        store.habitTables().seedHabit(habit(HABIT_ID, "ACTIVE"));
        store.habitTables().seedFactor(factor("ACTIVE"));
    }

    // ------------------------------------------------------------ 4.1 查看习惯

    @Test
    @DisplayName("4.1 GET /profile/me/habits：返回 habits/factors/personalized/sampleSource/updatedAt + 一条 VIEW 审计")
    void viewReturnsContractFieldsAndWritesViewAudit() throws Exception {
        MvcResult result = mvc.perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andReturn();
        String body = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode json = JSON.readTree(body);
        JsonNode data = json.path("data");

        // 信封
        assertThat(json.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(json.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.OK));

        // habits[]：契约 HabitItem 的字段逐个断言
        JsonNode habits = data.path("habits");
        assertThat(habits).hasSize(1);
        JsonNode habit = habits.get(0);
        assertThat(habit.path("habitId").asText()).isEqualTo(HABIT_ID);
        assertThat(habit.path("habitType").asText()).isEqualTo(HABIT_TYPE);
        assertThat(habit.path("topicKey").asText()).isEqualTo(TOPIC_KEY);
        assertThat(habit.path("topicLabel").isNull()).as("库内无 topic_label 列，不拿 topicKey 冒充").isTrue();
        assertThat(habit.path("weight").asDouble()).isEqualTo(0.72);
        assertThat(habit.path("confidence").asDouble()).isEqualTo(0.85);
        assertThat(habit.path("sampleCount").asInt()).isEqualTo(37);
        assertThat(habit.path("sampleSource").asText()).isEqualTo("BEHAVIOR");
        assertThat(habit.path("evidence")).hasSize(1);
        assertThat(habit.path("evidence").get(0).path("summary").asText())
                .isEqualTo("近 90 天内 11 次在同类中选择了溯源链完整的选项");
        assertThat(habit.path("evidence").get(0).path("occurredAt").asText())
                .isEqualTo("2026-09-10T09:30:00Z");
        assertThat(habit.path("lastSeenAt").asText()).isEqualTo("2026-09-16T02:00:00Z");

        // factors[]：契约 HabitFactor 的字段
        JsonNode factors = data.path("factors");
        assertThat(factors).hasSize(1);
        JsonNode factor = factors.get(0);
        assertThat(factor.path("factorId").asText()).isEqualTo(FACTOR_ID);
        assertThat(factor.path("factorCode").asText()).isEqualTo(FACTOR_CODE);
        assertThat(factor.path("weight").asDouble()).isEqualTo(0.42);
        assertThat(factor.path("confidence").asDouble()).isEqualTo(0.80);
        assertThat(factor.path("sampleCount").asInt()).isEqualTo(17);
        assertThat(factor.path("evidence").get(0).path("summary").asText())
                .isEqualTo("17 次采购中 11 次在同类中选择单价较低且溯源完整的选项");
        assertThat(factor.path("lastEvidenceAt").asText()).isEqualTo("2026-09-16T02:00:00Z");

        // 其余三类内容
        assertThat(data.path("personalized").asBoolean()).isTrue();
        assertThat(data.path("sampleSource").asText()).isEqualTo("BEHAVIOR");
        assertThat(data.path("updatedAt").asText()).isEqualTo("2026-09-16T02:00:00Z");

        // R1：不返回契约未声明的字段（生命周期 / 跨账号标识 / 价格）
        assertThat(data.has("status")).isFalse();
        assertThat(habit.has("status")).isFalse();
        assertThat(habit.has("cleanupDeadline")).isFalse();
        assertThat(body).doesNotContain("accountId").doesNotContain("deletedAt")
                .doesNotContain("cleanupDeadline").doesNotContain("\"price\"");

        // 审计：一条 VIEW，明细按 er.md §6.3 定稿文案
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("VIEW");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("查看习惯");
        assertThat(store.audits.get(0).getAccountId()).isEqualTo(ACCOUNT);
        assertThat(store.audits.get(0).getAuditId()).isPositive();
        assertThat(store.audits.get(0).getCreatedAt()).isNotNull();
        // 读与审计在同一事务内
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("4.1 无习惯数据时返回 200：两个列表为空、personalized 与 sampleSource 照实、仍写 VIEW 审计")
    void viewWithoutHabitRowsReturnsEmptyListsAndStillAudits() throws Exception {
        InMemoryProfileStateDao empty = new InMemoryProfileStateDao();
        empty.seedProfile(profile("ENABLED", "ACTIVE"));

        MvcResult result = mvcOf(empty, false).perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode data = json(result).path("data");

        assertThat(data.path("habits")).isEmpty();
        assertThat(data.path("factors")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isTrue();
        assertThat(data.path("sampleSource").asText()).as("M1 无交易样本，如实标 BEHAVIOR").isEqualTo("BEHAVIOR");
        assertThat(data.path("updatedAt").isNull()).isTrue();
        assertThat(empty.audits).hasSize(1);
        assertThat(empty.audits.get(0).getAction()).isEqualTo("VIEW");
    }

    // ------------------------------------------------------------ 4.2 清除习惯

    @Test
    @DisplayName("4.2 DELETE /profile/me/habits：置 DELETED + 30 天期限 + 一条 DELETE 审计；随后查看列表为空")
    void purgeMarksDeletedAndThenListIsEmpty() throws Exception {
        MvcResult purge = mvc.perform(self(delete("/profile/me/habits")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PURGED"))
                .andExpect(jsonPath("$.data.cleanupDays").value(30))
                .andReturn();
        assertThat(json(purge).get("code").asInt()).isZero();

        // 两表同批软删，期限 = 删除时间 + 30 天
        ProfileHabit habit = store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        ProfileHabitFactor factor = store.habitTables().factor(ACCOUNT, FACTOR_CODE);
        assertThat(habit.getStatus()).isEqualTo("DELETED");
        assertThat(factor.getStatus()).isEqualTo("DELETED");
        assertThat(habit.getDeletedAt()).isNotNull();
        assertThat(habit.getCleanupDeadline()).isEqualTo(habit.getDeletedAt().plusDays(30));
        assertThat(factor.getCleanupDeadline()).as("两张表的清理期限一致").isEqualTo(habit.getCleanupDeadline());

        // 清除后列表为空（DELETED 行不得返回）
        JsonNode data = json(mvc.perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk()).andReturn()).path("data");
        assertThat(data.path("habits")).isEmpty();
        assertThat(data.path("factors")).isEmpty();

        // 审计：清除一条 DELETE + 随后查看一条 VIEW
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits.get(0).getAction()).isEqualTo("DELETE");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("清除习惯与影响因素");
        assertThat(store.audits.get(1).getAction()).isEqualTo("VIEW");
    }

    @Test
    @DisplayName("4.2 审计写失败：清除整体失败 500 + 5001，两表状态不变（同事务回滚）")
    void purgeRollsBackWhenAuditFails() throws Exception {
        store.failAuditInsert = true;

        MvcResult result = mvc.perform(self(delete("/profile/me/habits")))
                .andExpect(status().isInternalServerError())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.habitTables().factor(ACCOUNT, FACTOR_CODE).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.audits).isEmpty();
    }

    // ------------------------------------------------- 4.3 关闭个性化 / 删除画像 / 未成年

    @Test
    @DisplayName("4.3 关闭个性化后：习惯与因素 DISABLED，查看仍返回上次结论且 personalized=false")
    void viewAfterOptOutReturnsLastConclusionWithPersonalizedFalse() throws Exception {
        mvc.perform(self(post("/profile/me/opt-out"))).andExpect(status().isOk());

        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus())
                .as("关闭个性化 → 习惯置 DISABLED").isEqualTo("DISABLED");
        assertThat(store.habitTables().factor(ACCOUNT, FACTOR_CODE).getStatus())
                .as("关闭个性化 → 因素置 DISABLED").isEqualTo("DISABLED");

        JsonNode data = json(mvc.perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk()).andReturn()).path("data");
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(data.path("habits")).as("返回上次结论（DISABLED 仍可见）").hasSize(1);
        assertThat(data.path("factors")).hasSize(1);
    }

    @Test
    @DisplayName("4.3 删除画像：习惯与因素同批 DELETED，清理期限与画像完全一致；随后查看为空")
    void deleteProfileLinksHabitsWithSameCleanupDeadline() throws Exception {
        mvc.perform(self(delete("/profile/me"))).andExpect(status().isOk());

        Profile profile = store.profileOf(ACCOUNT);
        ProfileHabit habit = store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        ProfileHabitFactor factor = store.habitTables().factor(ACCOUNT, FACTOR_CODE);
        assertThat(profile.getStatus()).isEqualTo("DELETED");
        assertThat(habit.getStatus()).isEqualTo("DELETED");
        assertThat(factor.getStatus()).isEqualTo("DELETED");
        assertThat(habit.getDeletedAt())
                .as("删除时间与画像同源（同一时间戳）").isEqualTo(profile.getDeletedAt());
        assertThat(habit.getCleanupDeadline())
                .as("习惯清理期限与画像一致").isEqualTo(profile.getCleanupDeadline());
        assertThat(factor.getCleanupDeadline())
                .as("因素清理期限与画像一致").isEqualTo(profile.getCleanupDeadline());

        JsonNode data = json(mvc.perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk()).andReturn()).path("data");
        assertThat(data.path("habits")).isEmpty();
        assertThat(data.path("factors")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("4.3 未成年人：返回空 habits/factors + personalized=false，200 不报错，仍写 VIEW 审计")
    void minorGetsEmptyHabitsWithoutError() throws Exception {
        MvcResult result = mvcOf(store, true).perform(self(get("/profile/me/habits")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andReturn();
        JsonNode data = json(result).path("data");

        assertThat(data.path("habits")).isEmpty();
        assertThat(data.path("factors")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus())
                .as("未成年人只是读侧返回空，不改库内状态").isEqualTo("ACTIVE");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("VIEW");
    }

    // --------------------------------------------------------- 未登录 / 越权

    @Test
    @DisplayName("4.1 未登录：GET /profile/me/habits 缺 X-User-Id → 401 + 2001，不读库不写审计")
    void viewWithoutUserIdReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(get("/profile/me/habits").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(store.transactions).isZero();
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("4.2 越权：DELETE /profile/me/habits?accountId=他人 → 403 + 2002，习惯不被清除")
    void purgeForeignAccountReturnsForbidden() throws Exception {
        MvcResult result = mvc.perform(self(delete("/profile/me/habits"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.audits).isEmpty();
        assertThat(store.transactions).isZero();
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileStateDao dao, boolean minor) {
        ProfileMeService me = new ProfileMeService(dao, new ProfileAuditIdSource());
        HabitRightsService habits = new HabitRightsService(dao, new ProfileAuditIdSource(), accountId -> minor);
        ProfileRightsService rights = new ProfileRightsService(dao, new ProfileAuditIdSource());
        return MockMvcBuilders.standaloneSetup(
                        new ProfileMeController(me, habits), new ProfileRightsController(rights))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static Profile profile(String authStatus, String status) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setAuthStatus(authStatus);
        profile.setStatus(status);
        profile.setCreatedAt(COMPUTED_AT);
        profile.setUpdatedAt(COMPUTED_AT);
        return profile;
    }

    private static ProfileHabit habit(String habitId, String status) {
        ProfileHabit habit = new ProfileHabit();
        habit.setHabitId(habitId);
        habit.setAccountId(ACCOUNT);
        habit.setHabitType(HABIT_TYPE);
        habit.setTopicKey(TOPIC_KEY);
        habit.setWeight(new BigDecimal("0.7200"));
        habit.setConfidence(new BigDecimal("0.8500"));
        habit.setSampleCount(37);
        habit.setSampleSource("BEHAVIOR");
        habit.setEvidence("[{\"summary\":\"近 90 天内 11 次在同类中选择了溯源链完整的选项\","
                + "\"occurredAt\":\"2026-09-10T09:30:00Z\"}]");
        habit.setStatus(status);
        habit.setFirstSeenAt(COMPUTED_AT);
        habit.setLastSeenAt(COMPUTED_AT);
        habit.setUpdatedAt(COMPUTED_AT);
        return habit;
    }

    private static ProfileHabitFactor factor(String status) {
        ProfileHabitFactor factor = new ProfileHabitFactor();
        factor.setFactorId(FACTOR_ID);
        factor.setAccountId(ACCOUNT);
        factor.setFactorCode(FACTOR_CODE);
        factor.setWeight(new BigDecimal("0.4200"));
        factor.setConfidence(new BigDecimal("0.8000"));
        factor.setSampleCount(17);
        factor.setEvidence("[{\"summary\":\"17 次采购中 11 次在同类中选择单价较低且溯源完整的选项\"}]");
        factor.setStatus(status);
        factor.setLastEvidenceAt(COMPUTED_AT);
        factor.setUpdatedAt(COMPUTED_AT);
        return factor;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}