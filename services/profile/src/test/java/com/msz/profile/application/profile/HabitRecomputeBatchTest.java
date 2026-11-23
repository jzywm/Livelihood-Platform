package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.application.port.AicoreUnavailableException;
import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.domain.support.HabitRecomputeLeaseKey;
import com.msz.profile.domain.support.InProcessHabitRecomputeLease;
import com.msz.profile.pojo.bo.HabitConclusionItem;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.bo.HabitFactorItem;
import com.msz.profile.pojo.bo.HabitRecomputeBatchSummary;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.3 验收：两档批任务（{@link HabitRecomputeBatch}）的候选范围、计数与容错。
 *
 * <p><b>测试形态</b>：真实 Batch + 真实 Service + 内存 DAO + 端口替身（不连 MySQL / AICORE / Redis）。
 * 断言的是「任务入口只负责取待重算账户 → 逐个调 Service」（R4）与两档候选范围的差别。</p>
 *
 * <p><b>覆盖点</b>：每日增量只取窗口结束日有聚合的账户；每周全量取整个窗口；单账户异常不终止整批；
 * 失败与租约跳过分别计数；同日两档重叠时后到者被租约挡住。</p>
 */
class HabitRecomputeBatchTest {

    private static final LocalDate RUN_DATE = LocalDate.of(2026, 11, 22);
    private static final LocalDate PERIOD_END = LocalDate.of(2026, 11, 21);
    private static final String HABIT_TYPE = "CATEGORY_PREF";
    private static final String TOPIC_KEY = "CAT_FOOD_GRAIN";
    private static final String FACTOR_CODE = "PRICE";
    private static final String LEASE_PREFIX = "profile:habit:recompute";

    private static final long ACCOUNT_A = 20261122001L;
    private static final long ACCOUNT_B = 20261122002L;
    private static final long ACCOUNT_C = 20261122003L;

    private InMemoryHabitRecomputeDao dao;
    private FakeHabitSummaryPort port;
    private InProcessHabitRecomputeLease lease;
    private HabitRecomputeMetrics metrics;
    private HabitRecomputeService service;
    private HabitRecomputeBatch batch;

    @BeforeEach
    void setUp() {
        dao = new InMemoryHabitRecomputeDao();
        port = new FakeHabitSummaryPort();
        lease = new InProcessHabitRecomputeLease();
        metrics = new HabitRecomputeMetrics();
        service = new HabitRecomputeService(dao, port, lease, metrics, 90, 20,
                LEASE_PREFIX, Duration.ofHours(1), "profile-test");
        batch = new HabitRecomputeBatch(dao, service, 90, 1);
    }

    @Test
    @DisplayName("3.3 每日增量：只重算「窗口结束日当天有聚合行」的账户，窗口内的旧账户不动")
    void dailyOnlyRecomputesAccountsWithLatestDayAggregation() {
        dao.seedAgg(ACCOUNT_A, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedAgg(ACCOUNT_B, PERIOD_END.minusDays(10), "VIEW", TOPIC_KEY, 3);
        port.respond(resultFor(ACCOUNT_A, "hab_aaaa0000bbbb1111cccc2222"));

        HabitRecomputeBatchSummary summary = batch.runDaily(RUN_DATE);

        assertThat(summary.mode()).isEqualTo(HabitRecomputeMode.DAILY_INCREMENTAL);
        assertThat(summary.runDate()).isEqualTo(RUN_DATE);
        assertThat(summary.periodEnd()).as("窗口结束日 = 运行日 - 1").isEqualTo(PERIOD_END);
        assertThat(summary.periodStart()).as("90 天窗口含首尾").isEqualTo(LocalDate.of(2026, 8, 24));
        assertThat(summary.candidates()).as("只有 A 当天有新增聚合").isEqualTo(1);
        assertThat(summary.succeeded()).isEqualTo(1);
        assertThat(port.calls()).isEqualTo(1);
        assertThat(dao.habit(ACCOUNT_A, HABIT_TYPE, TOPIC_KEY)).isNotNull();
        assertThat(dao.habit(ACCOUNT_B, HABIT_TYPE, TOPIC_KEY)).as("旧账户本批不重算").isNull();
    }

    @Test
    @DisplayName("3.3 每周全量：重算整个滚动窗口内有聚合行的全部账户（纠正漂移）")
    void fullRecomputesWholeWindow() {
        dao.seedAgg(ACCOUNT_A, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedAgg(ACCOUNT_B, PERIOD_END.minusDays(10), "VIEW", TOPIC_KEY, 3);
        port.respond(resultFor(ACCOUNT_A, "hab_aaaa0000bbbb1111cccc2222"));
        port.respond(resultFor(ACCOUNT_B, "hab_bbbb1111cccc2222dddd3333"));

        HabitRecomputeBatchSummary summary = batch.runFull(RUN_DATE);

        assertThat(summary.mode()).isEqualTo(HabitRecomputeMode.WEEKLY_FULL);
        assertThat(summary.candidates()).isEqualTo(2);
        assertThat(summary.succeeded()).isEqualTo(2);
        assertThat(port.calls()).isEqualTo(2);
        assertThat(dao.habit(ACCOUNT_A, HABIT_TYPE, TOPIC_KEY)).isNotNull();
        assertThat(dao.habit(ACCOUNT_B, HABIT_TYPE, TOPIC_KEY)).isNotNull();
    }

    @Test
    @DisplayName("3.2 AICORE 失败逐账户计数：失败账户保留上一版，其余账户照常重算")
    void countsFailuresPerAccountAndKeepsGoing() {
        dao.seedAgg(ACCOUNT_A, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedAgg(ACCOUNT_B, PERIOD_END, "VIEW", TOPIC_KEY, 7);
        dao.seedAgg(ACCOUNT_C, PERIOD_END, "VIEW", TOPIC_KEY, 2);
        port.respond(resultFor(ACCOUNT_A, "hab_aaaa0000bbbb1111cccc2222"));
        port.fail(new AicoreUnavailableException(HabitFailureReason.TIMEOUT, "读超时"));
        port.respond(resultFor(ACCOUNT_C, "hab_cccc2222dddd3333eeee4444"));

        HabitRecomputeBatchSummary summary = batch.runDaily(RUN_DATE);

        assertThat(summary.candidates()).isEqualTo(3);
        assertThat(summary.succeeded()).isEqualTo(2);
        assertThat(summary.failed()).isEqualTo(1);
        assertThat(summary.habitsWritten()).isEqualTo(2);
        assertThat(summary.factorsWritten()).isEqualTo(2);
        assertThat(dao.habit(ACCOUNT_B, HABIT_TYPE, TOPIC_KEY)).as("失败账户不写库（保留上一版）").isNull();
        assertThat(metrics.failures(HabitFailureReason.TIMEOUT)).isEqualTo(1);
    }

    @Test
    @DisplayName("3.3 单账户意外异常不终止整批：前一个异常只记失败，后续账户继续重算")
    void unexpectedAccountExceptionDoesNotAbortBatch() {
        dao.seedAgg(ACCOUNT_A, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        dao.seedAgg(ACCOUNT_B, PERIOD_END, "VIEW", TOPIC_KEY, 7);
        port.fail(new IllegalStateException("脏数据导致的意外异常"));
        port.respond(resultFor(ACCOUNT_B, "hab_bbbb1111cccc2222dddd3333"));

        HabitRecomputeBatchSummary summary = batch.runFull(RUN_DATE);

        assertThat(summary.candidates()).isEqualTo(2);
        assertThat(summary.failed()).isEqualTo(1);
        assertThat(summary.succeeded()).isEqualTo(1);
        assertThat(dao.habit(ACCOUNT_B, HABIT_TYPE, TOPIC_KEY)).isNotNull();
    }

    @Test
    @DisplayName("3.3 同日两档重叠：租约被占时后到者整批跳过（skippedByLease 计数），释放后可执行")
    void overlapOnSameDaySkipsByLease() {
        dao.seedAgg(ACCOUNT_A, PERIOD_END, "VIEW", TOPIC_KEY, 12);
        String key = HabitRecomputeLeaseKey.of(LEASE_PREFIX, ACCOUNT_A, RUN_DATE);
        assertThat(lease.tryAcquire(key, "weekly-instance:nonce", Duration.ofHours(1))).isTrue();

        HabitRecomputeBatchSummary blocked = batch.runDaily(RUN_DATE);

        assertThat(blocked.candidates()).isEqualTo(1);
        assertThat(blocked.skippedByLease()).isEqualTo(1);
        assertThat(blocked.succeeded()).isZero();
        assertThat(port.calls()).isZero();
        assertThat(dao.habits).isEmpty();

        assertThat(lease.release(key, "weekly-instance:nonce")).isTrue();
        port.respond(resultFor(ACCOUNT_A, "hab_aaaa0000bbbb1111cccc2222"));
        HabitRecomputeBatchSummary afterRelease = batch.runFull(RUN_DATE);
        assertThat(afterRelease.succeeded()).isEqualTo(1);
        assertThat(dao.habit(ACCOUNT_A, HABIT_TYPE, TOPIC_KEY)).isNotNull();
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