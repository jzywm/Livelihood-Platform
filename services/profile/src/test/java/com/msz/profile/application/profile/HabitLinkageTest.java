package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.InProcessHabitRecomputeLease;
import com.msz.profile.pojo.bo.HabitConclusionItem;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.bo.HabitFactorItem;
import com.msz.profile.pojo.bo.HabitRecomputeBatchSummary;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import com.msz.profile.pojo.dto.ProfileUpdateRequest;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.ProfileDeleteView;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.3 的联动用例（Service 层，Mapper/DAO 替身，design D9）。
 *
 * <p><b>覆盖的 spec Scenario</b>：删除画像联动习惯、关闭个性化停止重算并返回上次结论。</p>
 *
 * <p><b>为什么在 Service 层另测</b>：控制器用例只能看到 HTTP 结果；这里要断言「同一事务、同一时间戳」
 * 的落点（{@code deleted_at} / {@code cleanup_deadline} 与画像本体逐值相等）、「关闭个性化后重算任务
 * 根本不调 AICORE」以及「重复清除不顺延期限」——这些是 R4 / R6 的硬约束。</p>
 */
class HabitLinkageTest {

    private static final long ACCOUNT = 20260825001L;
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final LocalDate RUN_DATE = LocalDate.of(2026, 11, 22);
    private static final LocalDate PERIOD_END = LocalDate.of(2026, 11, 21);
    private static final String HABIT_TYPE = "CATEGORY_PREF";
    private static final String TOPIC_KEY = "CAT_FOOD_GRAIN";
    private static final String FACTOR_CODE = "PRICE";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");

    private InMemoryProfileStateDao store;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        store.seedProfile(profile(ACCOUNT, "ENABLED", "ACTIVE"));
        store.habitTables().seedHabit(habit(ACCOUNT, TOPIC_KEY, "ACTIVE"));
        store.habitTables().seedFactor(factor(ACCOUNT, "ACTIVE"));
    }

    // ------------------------------------------------------- 关闭 / 重新开启个性化

    @Test
    @DisplayName("4.3 PUT personalized=false：习惯与因素置 DISABLED，写 OPT_OUT 审计，同一次事务")
    void putPersonalizedFalseDisablesHabitsAndFactors() {
        new ProfileMeService(store, new ProfileAuditIdSource())
                .update(ACCOUNT, new ProfileUpdateRequest(null, null, null, false));

        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus())
                .isEqualTo("DISABLED");
        assertThat(store.habitTables().factor(ACCOUNT, FACTOR_CODE).getStatus())
                .isEqualTo("DISABLED");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("OPT_OUT");
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("4.3 POST opt-out：习惯与因素置 DISABLED，写 OPT_OUT 审计")
    void optOutDisablesHabitsAndFactors() {
        new ProfileRightsService(store, new ProfileAuditIdSource()).optOut(ACCOUNT);

        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus())
                .isEqualTo("DISABLED");
        assertThat(store.habitTables().factor(ACCOUNT, FACTOR_CODE).getStatus())
                .isEqualTo("DISABLED");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("OPT_OUT");
    }

    @Test
    @DisplayName("4.3 PUT personalized=true：DISABLED 恢复 ACTIVE，已 DELETED 的行不复活")
    void putPersonalizedTrueRestoresDisabledRowsOnly() {
        store.habitTables().seedHabit(habit(ACCOUNT, TOPIC_KEY, "DISABLED"));
        store.habitTables().seedHabit(habit(ACCOUNT, "CAT_OTHER", "DELETED"));
        store.habitTables().seedFactor(factor(ACCOUNT, "DISABLED"));

        new ProfileMeService(store, new ProfileAuditIdSource())
                .update(ACCOUNT, new ProfileUpdateRequest(null, null, null, true));

        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getStatus())
                .as("重新开启个性化 → DISABLED 恢复 ACTIVE（er.md §3 ACTIVE ↔ DISABLED）")
                .isEqualTo("ACTIVE");
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, "CAT_OTHER").getStatus())
                .as("DELETED 是终态，不因重新开启而复活").isEqualTo("DELETED");
        assertThat(store.habitTables().factor(ACCOUNT, FACTOR_CODE).getStatus()).isEqualTo("ACTIVE");
        assertThat(store.audits.get(0).getAction()).isEqualTo("UPDATE");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("重新开启个性化");
    }

    // ------------------------------------------------------------- 删除画像联动

    @Test
    @DisplayName("4.3 删除画像：习惯与因素同批 DELETED，deleted_at / cleanup_deadline 与画像逐值相等")
    void deleteProfileLinksHabitsWithIdenticalDeadline() {
        ProfileDeleteView view = new ProfileRightsService(store, new ProfileAuditIdSource()).delete(ACCOUNT);

        Profile profile = store.profileOf(ACCOUNT);
        ProfileHabit habit = store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        ProfileHabitFactor factor = store.habitTables().factor(ACCOUNT, FACTOR_CODE);

        assertThat(profile.getStatus()).isEqualTo("DELETED");
        assertThat(view.cleanupDays()).isEqualTo(30);
        assertThat(habit.getStatus()).isEqualTo("DELETED");
        assertThat(factor.getStatus()).isEqualTo("DELETED");
        assertThat(habit.getDeletedAt()).isEqualTo(profile.getDeletedAt());
        assertThat(habit.getCleanupDeadline()).isEqualTo(profile.getCleanupDeadline());
        assertThat(factor.getDeletedAt()).isEqualTo(profile.getDeletedAt());
        assertThat(factor.getCleanupDeadline()).isEqualTo(profile.getCleanupDeadline());
        assertThat(profile.getCleanupDeadline()).isEqualTo(profile.getDeletedAt().plusDays(30));
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("DELETE");
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("4.2 重复清除习惯：幂等返回 PURGED，沿用首次 cleanup_deadline（不顺延 30 天），每次留痕")
    void purgeIsIdempotentAndKeepsFirstDeadline() {
        HabitRightsService service = new HabitRightsService(store, new ProfileAuditIdSource(), id -> false);

        assertThat(service.purge(ACCOUNT).status()).isEqualTo("PURGED");
        LocalDateTime firstDeadline = store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY)
                .getCleanupDeadline();
        assertThat(firstDeadline).isNotNull();

        assertThat(service.purge(ACCOUNT).cleanupDays()).isEqualTo(30);
        assertThat(store.habitTables().habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getCleanupDeadline())
                .as("重复清除不重置期限").isEqualTo(firstDeadline);
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits).allSatisfy(audit -> {
            assertThat(audit.getAction()).isEqualTo("DELETE");
            assertThat(audit.getDetail()).isEqualTo("清除习惯与影响因素");
        });
    }

    // ------------------------------------------------------- 关闭个性化 → 停止重算

    @Test
    @DisplayName("4.3 关闭个性化后重算任务跳过该账户：不调 AICORE、不写回 ACTIVE，其余账户照常重算")
    void recomputeBatchSkipsAccountsWithPersonalizationOff() {
        // 同一 profile 行：ACCOUNT 已关闭个性化，OTHER 仍开启
        store.seedProfile(profile(OTHER_ACCOUNT, "ENABLED", "ACTIVE"));
        new ProfileRightsService(store, new ProfileAuditIdSource()).optOut(ACCOUNT);

        InMemoryHabitRecomputeDao dao = new InMemoryHabitRecomputeDao();
        dao.seedAgg(ACCOUNT, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedAgg(OTHER_ACCOUNT, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        // 重算 DAO 读的是同一张 profile 表：把上面已落库的画像行放进它的替身
        dao.seedProfile(store.profileOf(ACCOUNT));
        dao.seedProfile(store.profileOf(OTHER_ACCOUNT));

        FakeHabitSummaryPort port = new FakeHabitSummaryPort();
        port.respond(resultFor(OTHER_ACCOUNT, "hab_aaaa0000bbbb1111cccc2222"));
        HabitRecomputeService service = new HabitRecomputeService(dao, port,
                new InProcessHabitRecomputeLease(), new HabitRecomputeMetrics(), 90, 20,
                "profile:habit:recompute", Duration.ofHours(1), "profile-test");
        HabitRecomputeBatch batch = new HabitRecomputeBatch(dao, service, 90, 1);

        HabitRecomputeBatchSummary summary = batch.runDaily(RUN_DATE);

        assertThat(summary.candidates()).as("关闭个性化的账户不出现在候选里").isEqualTo(1);
        assertThat(summary.succeeded()).isEqualTo(1);
        assertThat(port.calls()).as("关闭个性化后不得再调 AICORE 重算").isEqualTo(1);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY))
                .as("跳过的账户不得被新建 ACTIVE 行").isNull();
        assertThat(dao.habit(OTHER_ACCOUNT, HABIT_TYPE, TOPIC_KEY)).isNotNull();
    }

    @Test
    @DisplayName("4.3 已删除画像的账户同样被重算跳过（status=DELETED 也算关闭个性化）")
    void recomputeBatchSkipsDeletedProfiles() {
        InMemoryHabitRecomputeDao dao = new InMemoryHabitRecomputeDao();
        dao.seedAgg(ACCOUNT, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedProfile(profile(ACCOUNT, "ENABLED", "DELETED"));

        FakeHabitSummaryPort port = new FakeHabitSummaryPort();
        HabitRecomputeService service = new HabitRecomputeService(dao, port,
                new InProcessHabitRecomputeLease(), new HabitRecomputeMetrics(), 90, 20,
                "profile:habit:recompute", Duration.ofHours(1), "profile-test");
        HabitRecomputeBatch batch = new HabitRecomputeBatch(dao, service, 90, 1);

        HabitRecomputeBatchSummary summary = batch.runDaily(RUN_DATE);

        assertThat(summary.candidates()).isZero();
        assertThat(port.calls()).isZero();
        assertThat(dao.habits).isEmpty();
    }

    @Test
    @DisplayName("4.3 无画像行的账户按列默认（ENABLED/ACTIVE）照常重算，不被误跳过")
    void recomputeBatchStillRunsForAccountsWithoutProfileRow() {
        InMemoryHabitRecomputeDao dao = new InMemoryHabitRecomputeDao();
        dao.seedAgg(ACCOUNT, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        FakeHabitSummaryPort port = new FakeHabitSummaryPort();
        port.respond(resultFor(ACCOUNT, "hab_aaaa0000bbbb1111cccc2222"));
        HabitRecomputeService service = new HabitRecomputeService(dao, port,
                new InProcessHabitRecomputeLease(), new HabitRecomputeMetrics(), 90, 20,
                "profile:habit:recompute", Duration.ofHours(1), "profile-test");
        HabitRecomputeBatch batch = new HabitRecomputeBatch(dao, service, 90, 1);

        HabitRecomputeBatchSummary summary = batch.runDaily(RUN_DATE);

        assertThat(summary.candidates()).isEqualTo(1);
        assertThat(summary.succeeded()).isEqualTo(1);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY)).isNotNull();
    }

    // ------------------------------------------------------------------ 夹具

    private static Profile profile(long accountId, String authStatus, String status) {
        Profile profile = new Profile();
        profile.setAccountId(accountId);
        profile.setAuthStatus(authStatus);
        profile.setStatus(status);
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileHabit habit(long accountId, String topicKey, String status) {
        ProfileHabit habit = new ProfileHabit();
        habit.setHabitId("hab_" + status.toLowerCase(java.util.Locale.ROOT) + topicKey.toLowerCase(java.util.Locale.ROOT));
        habit.setAccountId(accountId);
        habit.setHabitType(HABIT_TYPE);
        habit.setTopicKey(topicKey);
        habit.setWeight(new BigDecimal("0.7200"));
        habit.setConfidence(new BigDecimal("0.8500"));
        habit.setSampleCount(37);
        habit.setSampleSource("BEHAVIOR");
        habit.setStatus(status);
        habit.setFirstSeenAt(T0);
        habit.setLastSeenAt(T0);
        habit.setUpdatedAt(T0);
        return habit;
    }

    private static ProfileHabitFactor factor(long accountId, String status) {
        ProfileHabitFactor factor = new ProfileHabitFactor();
        factor.setFactorId("fac_" + FACTOR_CODE.toLowerCase(java.util.Locale.ROOT) + accountId);
        factor.setAccountId(accountId);
        factor.setFactorCode(FACTOR_CODE);
        factor.setWeight(new BigDecimal("0.4200"));
        factor.setConfidence(new BigDecimal("0.8000"));
        factor.setSampleCount(17);
        factor.setStatus(status);
        factor.setLastEvidenceAt(T0);
        factor.setUpdatedAt(T0);
        return factor;
    }

    private static HabitSummaryResult resultFor(long accountId, String habitId) {
        return new HabitSummaryResult("acc_" + accountId,
                List.of(new HabitConclusionItem(habitId, HABIT_TYPE, TOPIC_KEY,
                        new BigDecimal("0.7200"), new BigDecimal("0.8500"), 37,
                        List.of(new HabitEvidenceItem("近 90 天内 11 次在同类中选择了溯源链完整的选项",
                                "2026-09-10T09:30:00Z")))),
                List.of(new HabitFactorItem("fac_3a2b1c0d9e8f7766554433221100", FACTOR_CODE,
                        new BigDecimal("0.4200"), new BigDecimal("0.8500"), 17,
                        List.of(new HabitEvidenceItem("17 次采购中 11 次在同类中选择单价较低且溯源完整的选项", null)))),
                "BEHAVIOR", Instant.parse("2026-11-22T02:00:00Z"), false, 90);
    }
}