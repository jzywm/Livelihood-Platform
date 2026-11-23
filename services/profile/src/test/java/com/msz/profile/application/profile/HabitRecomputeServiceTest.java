package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.application.port.AicoreUnavailableException;
import com.msz.profile.application.port.HabitSummaryCommand;
import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.domain.model.HabitRecomputeStatus;
import com.msz.profile.domain.model.HabitStatus;
import com.msz.profile.domain.support.HabitRecomputeLeaseKey;
import com.msz.profile.domain.support.InProcessHabitRecomputeLease;
import com.msz.profile.pojo.bo.HabitConclusionItem;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.bo.HabitFactorItem;
import com.msz.profile.pojo.bo.HabitRecomputeOutcome;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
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
 * 任务 3.1 / 3.2 / 3.3 验收：单账户习惯重算用例（{@link HabitRecomputeService}）。
 *
 * <p><b>测试形态</b>：真实 Service + 内存 {@link InMemoryHabitRecomputeDao}（模拟两张表的唯一键覆盖）
 * + {@link FakeHabitSummaryPort}（回放 AICORE 契约形状的结论，不算任何东西）+ 真实的
 * {@link InProcessHabitRecomputeLease}（租约语义与 Redis 实现同契约）。不连 MySQL、不连 AICORE、
 * 不连 Redis（design D9）。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>3.1 覆盖而非追加：同一账户重算两次行数不变；{@code habit_id} / {@code factor_id} 与 AICORE
 *       下发值逐字相等；{@code sampleSource} 原样落库；</li>
 *   <li>3.2 失败保留上一版：超时 / 5xx / 响应不合法 / 样本不足时既有行数与内容完全不变，
 *       失败指标按原因计数；</li>
 *   <li>3.3 租约：竞争时只有一个执行者；跨日互不跳过且不重复写同一天；失败后租约释放；</li>
 *   <li>R7：{@code DISABLED} / {@code DELETED} 行不被改回 {@code ACTIVE}、内容不变。</li>
 * </ul>
 */
class HabitRecomputeServiceTest {

    private static final long ACCOUNT = 20261122001L;
    private static final long OTHER_ACCOUNT = 20261122002L;
    private static final LocalDate RUN_DATE = LocalDate.of(2026, 11, 22);
    private static final LocalDate STAT_DATE = LocalDate.of(2026, 11, 21);
    private static final String HABIT_TYPE = "CATEGORY_PREF";
    private static final String TOPIC_KEY = "CAT_FOOD_GRAIN";
    private static final String FACTOR_CODE = "PRICE";
    /** AICORE 第一次下发的业务号（varchar(32)：hab_ / fac_ + 28 位）。 */
    private static final String HABIT_ID_FIRST = "hab_8f7e6d5c4b3a2910abcdef012345";
    private static final String FACTOR_ID_FIRST = "fac_3a2b1c0d9e8f7766554433221100";
    /** AICORE 第二次下发的业务号（重算换号，PROFILE 原样覆盖）。 */
    private static final String HABIT_ID_SECOND = "hab_00112233445566778899aabbccdd";
    private static final String FACTOR_ID_SECOND = "fac_ffeeddccbbaa9988776655443322";
    private static final Instant COMPUTED_AT = Instant.parse("2026-11-22T02:00:00Z");
    private static final String LEASE_PREFIX = "profile:habit:recompute";
    private static final Duration LEASE_TTL = Duration.ofHours(1);
    private static final String INSTANCE_ID = "profile-test";

    private InMemoryHabitRecomputeDao dao;
    private FakeHabitSummaryPort port;
    private InProcessHabitRecomputeLease lease;
    private HabitRecomputeMetrics metrics;
    private HabitRecomputeService service;

    @BeforeEach
    void setUp() {
        dao = new InMemoryHabitRecomputeDao();
        port = new FakeHabitSummaryPort();
        lease = new InProcessHabitRecomputeLease();
        metrics = new HabitRecomputeMetrics();
        service = newService(dao, port, lease, metrics);
        // 窗口内一条日聚合：账户 × 2026-11-21 × VIEW × 品类
        dao.seedAgg(ACCOUNT, STAT_DATE, "VIEW", TOPIC_KEY, 12);
    }

    private static HabitRecomputeService newService(InMemoryHabitRecomputeDao dao, FakeHabitSummaryPort port,
                                                    InProcessHabitRecomputeLease lease,
                                                    HabitRecomputeMetrics metrics) {
        return new HabitRecomputeService(dao, port, lease, metrics, 90, 20, LEASE_PREFIX, LEASE_TTL, INSTANCE_ID);
    }

    // ------------------------------------------------------------ 3.1 覆盖写与原样发号

    @Test
    @DisplayName("3.1 AICORE 下发的 habit_id / factor_id 逐字落库，sampleSource 与证据原样写入")
    void writesAicoreIdsVerbatim() {
        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));

        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(outcome.habitsWritten()).isEqualTo(1);
        assertThat(outcome.factorsWritten()).isEqualTo(1);

        ProfileHabit habit = dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        assertThat(habit).isNotNull();
        assertThat(habit.getHabitId()).as("AICORE 发号原样落库，PROFILE 不重新发号（design D4）")
                .isEqualTo(HABIT_ID_FIRST);
        assertThat(habit.getStatus()).isEqualTo(HabitStatus.ACTIVE.name());
        assertThat(habit.getWeight()).isEqualByComparingTo("0.7200");
        assertThat(habit.getConfidence()).isEqualByComparingTo("0.8500");
        assertThat(habit.getSampleCount()).isEqualTo(37);
        assertThat(habit.getSampleSource()).as("无交易期样本来源如实标注 BEHAVIOR").isEqualTo("BEHAVIOR");
        assertThat(habit.getEvidence()).contains("近 90 天内 11 次在同类中选择了溯源链完整的选项")
                .as("证据只存结构化摘要，不存人格标签").doesNotContain("价格敏感型", "中高消费");

        ProfileHabitFactor factor = dao.factor(ACCOUNT, FACTOR_CODE);
        assertThat(factor).isNotNull();
        assertThat(factor.getFactorId()).isEqualTo(FACTOR_ID_FIRST);
        assertThat(factor.getStatus()).isEqualTo(HabitStatus.ACTIVE.name());
        assertThat(factor.getWeight()).isEqualByComparingTo("0.4200");
        assertThat(dao.writeTransactions).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 重算两次按唯一键覆盖：行数不变，habit_id / weight 换成第二次下发值（不追加历史）")
    void rerunOverwritesInsteadOfAppending() {
        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));
        service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);
        int habitRowsAfterFirst = dao.habits.size();
        int factorRowsAfterFirst = dao.factors.size();

        port.respond(result(HABIT_ID_SECOND, FACTOR_ID_SECOND, "0.3100", "0.6600"));
        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(dao.habits).as("同一账户重算后习惯行数不变（覆盖而非追加）").hasSize(habitRowsAfterFirst);
        assertThat(dao.factors).hasSize(factorRowsAfterFirst);
        assertThat(dao.habits).hasSize(1);
        assertThat(dao.factors).hasSize(1);

        ProfileHabit habit = dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        assertThat(habit.getHabitId()).isEqualTo(HABIT_ID_SECOND);
        assertThat(habit.getWeight()).isEqualByComparingTo("0.3100");
        assertThat(dao.habitUpserts).as("两次各写一行，不是同一行被追加").hasSize(2);
        assertThat(dao.habitUpserts.get(1).getHabitId()).isEqualTo(HABIT_ID_SECOND);

        ProfileHabitFactor factor = dao.factor(ACCOUNT, FACTOR_CODE);
        assertThat(factor.getFactorId()).isEqualTo(FACTOR_ID_SECOND);
        assertThat(factor.getWeight()).isEqualByComparingTo("0.6600");
    }

    @Test
    @DisplayName("3.1 请求按契约构造：acc_ 前缀、90 天窗口（含首尾）、窗口内日聚合逐行搬运")
    void sendsContractShapedRequest() {
        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));

        service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        HabitSummaryCommand request = port.lastRequest();
        assertThat(request.accountId()).isEqualTo("acc_" + ACCOUNT);
        assertThat(request.periodEnd()).isEqualTo(STAT_DATE);
        assertThat(request.periodStart()).as("90 天窗口含首尾：periodEnd 往前 89 天").isEqualTo(LocalDate.of(2026, 8, 24));
        assertThat(request.windowDays()).isEqualTo(90);
        assertThat(request.minSampleCount()).isEqualTo(20);
        assertThat(request.sampleSource()).isEqualTo("BEHAVIOR");
        assertThat(request.behaviorDailyAgg()).hasSize(1);
        HabitSummaryCommand.DailyAgg row = request.behaviorDailyAgg().get(0);
        assertThat(row.statDate()).isEqualTo(STAT_DATE);
        assertThat(row.eventType()).isEqualTo("VIEW");
        assertThat(row.categoryCode()).isEqualTo(TOPIC_KEY);
        assertThat(row.eventCount()).isEqualTo(12);
    }

    @Test
    @DisplayName("3.1 窗口内无日聚合：不调 AICORE、不写库、既有结论不动（不硬凑）")
    void skipsWithoutDataAndDoesNotCallAicore() {
        dao.seedHabit(existingHabit(HABIT_ID_FIRST, "0.7200", HabitStatus.ACTIVE));
        long vacantAccount = OTHER_ACCOUNT;

        HabitRecomputeOutcome outcome = service.recompute(vacantAccount, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.SKIPPED_NO_DATA);
        assertThat(port.calls()).as("没有入参就不该打 AICORE").isZero();
        assertThat(dao.writeTransactions).isZero();
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getWeight()).isEqualByComparingTo("0.7200");
    }

    // ------------------------------------------------------------ 3.2 失败保留上一版

    @Test
    @DisplayName("3.2 AICORE 超时：既有习惯与因素行数与内容完全不变，失败指标记 TIMEOUT")
    void timeoutKeepsPreviousVersion() {
        seedPreviousVersion();
        ProfileHabit before = dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        ProfileHabitFactor factorBefore = dao.factor(ACCOUNT, FACTOR_CODE);
        LocalDateTime updatedAtBefore = before.getUpdatedAt();
        int transactionsBefore = dao.writeTransactions;

        port.fail(new AicoreUnavailableException(HabitFailureReason.TIMEOUT, "读超时"));
        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.FAILED);
        assertThat(outcome.failureReason()).isEqualTo(HabitFailureReason.TIMEOUT);
        assertThat(outcome.habitsWritten()).isZero();
        assertThat(dao.habits).hasSize(1);
        assertThat(dao.factors).hasSize(1);
        assertThat(dao.writeTransactions).as("失败分支不进入写事务").isEqualTo(transactionsBefore);
        ProfileHabit after = dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        assertThat(after.getHabitId()).isEqualTo(HABIT_ID_FIRST);
        assertThat(after.getWeight()).isEqualByComparingTo("0.7200");
        assertThat(after.getUpdatedAt()).isEqualTo(updatedAtBefore);
        assertThat(dao.factor(ACCOUNT, FACTOR_CODE).getFactorId()).isEqualTo(factorBefore.getFactorId());
        assertThat(metrics.failures(HabitFailureReason.TIMEOUT)).isEqualTo(1);
        assertThat(metrics.totalFailures()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 AICORE 5xx：既有结论不变，失败指标记 UNAVAILABLE")
    void serverErrorKeepsPreviousVersion() {
        seedPreviousVersion();

        port.fail(new AicoreUnavailableException(HabitFailureReason.UNAVAILABLE, "HTTP 500"));
        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.WEEKLY_FULL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.FAILED);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getHabitId()).isEqualTo(HABIT_ID_FIRST);
        assertThat(dao.factor(ACCOUNT, FACTOR_CODE).getWeight()).isEqualByComparingTo("0.4200");
        assertThat(metrics.failures(HabitFailureReason.UNAVAILABLE)).isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 AICORE 响应不合契约：同样保留上一版，失败指标记 INVALID_RESPONSE")
    void invalidResponseKeepsPreviousVersion() {
        seedPreviousVersion();

        port.fail(new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "weight 越界"));
        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.FAILED);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getWeight()).isEqualByComparingTo("0.7200");
        assertThat(dao.factor(ACCOUNT, FACTOR_CODE).getFactorId()).isEqualTo(FACTOR_ID_FIRST);
        assertThat(metrics.failures(HabitFailureReason.INVALID_RESPONSE)).isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 样本不足（isEmpty）：不写不删，既有结论保留，结局仍是成功且标记 isEmpty")
    void emptySummaryKeepsPreviousVersion() {
        seedPreviousVersion();

        port.respond(new HabitSummaryResult("acc_" + ACCOUNT, List.of(), List.of(), "BEHAVIOR",
                COMPUTED_AT, true, 90));
        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(outcome.isEmpty()).isTrue();
        assertThat(dao.habits).hasSize(1);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getHabitId()).isEqualTo(HABIT_ID_FIRST);
        assertThat(dao.writeTransactions).as("空结论不进入写事务（不硬凑、不清空）").isZero();
    }

    // ------------------------------------------------------------ R7 不复活

    @Test
    @DisplayName("R7 既有 DISABLED 习惯与 DELETED 因素不被覆盖、也不被改回 ACTIVE，只写新键")
    void doesNotReviveInactiveRows() {
        ProfileHabit disabled = existingHabit(HABIT_ID_FIRST, "0.7200", HabitStatus.DISABLED);
        disabled.setDeletedAt(null);
        dao.seedHabit(disabled);
        ProfileHabitFactor deleted = new ProfileHabitFactor();
        deleted.setFactorId(FACTOR_ID_FIRST);
        deleted.setAccountId(ACCOUNT);
        deleted.setFactorCode(FACTOR_CODE);
        deleted.setWeight(new BigDecimal("0.4200"));
        deleted.setConfidence(new BigDecimal("0.8500"));
        deleted.setSampleCount(17);
        deleted.setStatus(HabitStatus.DELETED.name());
        deleted.setDeletedAt(LocalDateTime.of(2026, 10, 1, 0, 0));
        deleted.setCleanupDeadline(LocalDateTime.of(2026, 10, 31, 0, 0));
        dao.seedFactor(deleted);

        // AICORE 本次给出「同一习惯主题 + 同一因素码」的新结论，外加一个新品类
        HabitSummaryResult result = new HabitSummaryResult("acc_" + ACCOUNT,
                List.of(habit(HABIT_ID_SECOND, TOPIC_KEY, "0.3100"),
                        habit("hab_11112222333344445555666677", "CAT_FRESH_FRUIT", "0.5200")),
                List.of(factor(FACTOR_ID_SECOND, "0.6600")),
                "BEHAVIOR", COMPUTED_AT, false, 90);
        port.respond(result);

        HabitRecomputeOutcome outcome = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(outcome.habitsSkippedInactive()).isEqualTo(1);
        assertThat(outcome.factorsSkippedInactive()).isEqualTo(1);
        assertThat(outcome.habitsWritten()).as("只写新增的那个品类").isEqualTo(1);
        assertThat(outcome.factorsWritten()).isZero();

        ProfileHabit stillDisabled = dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY);
        assertThat(stillDisabled.getStatus()).isEqualTo(HabitStatus.DISABLED.name());
        assertThat(stillDisabled.getHabitId()).isEqualTo(HABIT_ID_FIRST);
        assertThat(stillDisabled.getWeight()).isEqualByComparingTo("0.7200");

        ProfileHabitFactor stillDeleted = dao.factor(ACCOUNT, FACTOR_CODE);
        assertThat(stillDeleted.getStatus()).isEqualTo(HabitStatus.DELETED.name());
        assertThat(stillDeleted.getDeletedAt()).isNotNull();
        assertThat(stillDeleted.getCleanupDeadline()).as("清理期限不被重算改写").isEqualTo(LocalDateTime.of(2026, 10, 31, 0, 0));

        ProfileHabit added = dao.habit(ACCOUNT, HABIT_TYPE, "CAT_FRESH_FRUIT");
        assertThat(added).isNotNull();
        assertThat(added.getHabitId()).isEqualTo("hab_11112222333344445555666677");
        assertThat(added.getStatus()).isEqualTo(HabitStatus.ACTIVE.name());
    }

    // ------------------------------------------------------------ 3.3 租约

    @Test
    @DisplayName("3.3 租约竞争：同账户同日的第二个执行者被跳过（不调 AICORE、不写库），释放后才可执行")
    void leaseCompetitionOnlyOneExecutes() {
        String key = HabitRecomputeLeaseKey.of(LEASE_PREFIX, ACCOUNT, RUN_DATE);
        // 另一个副本正持有该账户当天的租约（模拟并发窗口）
        assertThat(lease.tryAcquire(key, "other-instance:nonce", LEASE_TTL)).isTrue();

        HabitRecomputeOutcome skipped = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        assertThat(skipped.status()).isEqualTo(HabitRecomputeStatus.SKIPPED_LEASE);
        assertThat(skipped.habitsWritten()).isZero();
        assertThat(port.calls()).as("后到者不重复调 AICORE").isZero();
        assertThat(dao.habits).as("后到者不写库").isEmpty();
        assertThat(dao.writeTransactions).isZero();
        assertThat(lease.isHeld(key)).as("后到者的收尾不得删掉别人的租约（释放校验持有者）").isTrue();

        // 持有者释放后，同一账户同日才允许执行——证明「跳过」来自租约而不是永久失效
        assertThat(lease.release(key, "other-instance:nonce")).isTrue();
        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));
        HabitRecomputeOutcome executed = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);
        assertThat(executed.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(port.calls()).isEqualTo(1);
        assertThat(dao.habits).hasSize(1);
    }

    @Test
    @DisplayName("3.3 跨日：同一账户两天都执行（不互相跳过），且同一天不会被重复写")
    void crossDayRunsAreNotSkippedAndDoNotDuplicate() {
        LocalDate nextDay = RUN_DATE.plusDays(1);
        dao.seedAgg(ACCOUNT, nextDay.minusDays(1), "VIEW", TOPIC_KEY, 5);
        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));
        port.respond(result(HABIT_ID_SECOND, FACTOR_ID_SECOND, "0.3100", "0.6600"));

        HabitRecomputeOutcome day1 = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);
        HabitRecomputeOutcome day2 = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, nextDay);

        assertThat(day1.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(day2.status()).as("换一天不应被前一天的租约挡住").isEqualTo(HabitRecomputeStatus.SUCCEEDED);
        assertThat(port.calls()).isEqualTo(2);
        assertThat(port.requests.get(0).periodEnd()).isEqualTo(STAT_DATE);
        assertThat(port.requests.get(1).periodEnd()).isEqualTo(STAT_DATE.plusDays(1));
        assertThat(dao.habits).as("同一天只写一行（覆盖，不重复）").hasSize(1);
        assertThat(dao.habit(ACCOUNT, HABIT_TYPE, TOPIC_KEY).getHabitId()).isEqualTo(HABIT_ID_SECOND);
    }

    @Test
    @DisplayName("3.3 失败也释放租约：失败后同一账户同日可再次执行（不会永久占住）")
    void releasesLeaseAfterFailure() {
        port.fail(new AicoreUnavailableException(HabitFailureReason.TIMEOUT, "读超时"));
        service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);

        String key = HabitRecomputeLeaseKey.of(LEASE_PREFIX, ACCOUNT, RUN_DATE);
        assertThat(lease.isHeld(key)).as("收尾按持有者校验后已释放").isFalse();

        port.respond(result(HABIT_ID_FIRST, FACTOR_ID_FIRST, "0.7200", "0.4200"));
        HabitRecomputeOutcome retry = service.recompute(ACCOUNT, HabitRecomputeMode.DAILY_INCREMENTAL, RUN_DATE);
        assertThat(retry.status()).isEqualTo(HabitRecomputeStatus.SUCCEEDED);
    }

    // ------------------------------------------------------------ 构造

    private void seedPreviousVersion() {
        dao.seedHabit(existingHabit(HABIT_ID_FIRST, "0.7200", HabitStatus.ACTIVE));
        ProfileHabitFactor factor = new ProfileHabitFactor();
        factor.setFactorId(FACTOR_ID_FIRST);
        factor.setAccountId(ACCOUNT);
        factor.setFactorCode(FACTOR_CODE);
        factor.setWeight(new BigDecimal("0.4200"));
        factor.setConfidence(new BigDecimal("0.8500"));
        factor.setSampleCount(17);
        factor.setStatus(HabitStatus.ACTIVE.name());
        dao.seedFactor(factor);
    }

    private ProfileHabit existingHabit(String habitId, String weight, HabitStatus status) {
        ProfileHabit habit = new ProfileHabit();
        habit.setHabitId(habitId);
        habit.setAccountId(ACCOUNT);
        habit.setHabitType(HABIT_TYPE);
        habit.setTopicKey(TOPIC_KEY);
        habit.setWeight(new BigDecimal(weight));
        habit.setConfidence(new BigDecimal("0.8500"));
        habit.setSampleCount(37);
        habit.setSampleSource("BEHAVIOR");
        habit.setStatus(status.name());
        habit.setFirstSeenAt(LocalDateTime.of(2026, 9, 1, 0, 0));
        habit.setLastSeenAt(LocalDateTime.of(2026, 11, 21, 0, 0));
        habit.setUpdatedAt(LocalDateTime.of(2026, 11, 21, 0, 0));
        return habit;
    }

    private HabitSummaryResult result(String habitId, String factorId, String habitWeight, String factorWeight) {
        return new HabitSummaryResult("acc_" + ACCOUNT,
                List.of(habit(habitId, TOPIC_KEY, habitWeight)),
                List.of(factor(factorId, factorWeight)),
                "BEHAVIOR", COMPUTED_AT, false, 90);
    }

    private HabitConclusionItem habit(String habitId, String topicKey, String weight) {
        return new HabitConclusionItem(habitId, HABIT_TYPE, topicKey,
                new BigDecimal(weight), new BigDecimal("0.8500"), 37,
                List.of(new HabitEvidenceItem("近 90 天内 11 次在同类中选择了溯源链完整的选项",
                        "2026-09-10T09:30:00Z")));
    }

    private HabitFactorItem factor(String factorId, String weight) {
        return new HabitFactorItem(factorId, FACTOR_CODE,
                new BigDecimal(weight), new BigDecimal("0.8500"), 17,
                List.of(new HabitEvidenceItem("17 次采购中 11 次在同类中选择单价较低且溯源完整的选项", null)));
    }


}