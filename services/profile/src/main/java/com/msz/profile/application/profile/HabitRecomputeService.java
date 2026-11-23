package com.msz.profile.application.profile;

import com.msz.profile.application.port.AicoreUnavailableException;
import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.domain.model.HabitRecomputeLease;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.domain.model.HabitRecomputeStatus;
import com.msz.profile.domain.model.HabitStatus;
import com.msz.profile.domain.support.HabitRecomputeLeaseKey;
import com.msz.profile.domain.support.HabitRecomputeWindow;
import com.msz.profile.pojo.bo.HabitConclusionItem;
import com.msz.profile.pojo.bo.HabitFactorItem;
import com.msz.profile.pojo.bo.HabitRecomputeOutcome;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import com.msz.profile.application.port.HabitSummaryCommand;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.repository.HabitRecomputeDao;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 单账户习惯重算用例（任务 3.1 / 3.2 / 3.3；design D3 / D4 / D7）。
 *
 * <p><b>职责边界（PROFILE 只存不算）</b>：读窗口内 {@code behavior_daily_agg} → 调
 * {@code POST /aicore/habit/summarize} → 按唯一键覆盖写 {@code profile_habit} /
 * {@code profile_habit_factor}。本类<b>不含任何算法</b>（窗口、衰减、归一、证据生成都在 AICORE），
 * 也不重新发号（{@code habitId} / {@code factorId} 原样落库，design D4）。</p>
 *
 * <p><b>覆盖写（R1）</b>：写入按 {@code uk_account_habit(account_id, habit_type, topic_key)} 与
 * {@code uk_account_factor(account_id, factor_code)} 覆盖原行——同一账户重算两次行数不变，
 * {@code habit_id} / {@code factor_id} 换成 AICORE 本次下发值（不保留多版本历史）。</p>
 *
 * <p><b>失败保留上一版（R2 / spec「计算失败保留上一版结论」）</b>：AICORE 超时 / 5xx / 响应不可解析时
 * <b>直接返回失败结局</b>，不进入写事务、不删除也不清空既有结论；只通过
 * {@link HabitRecomputeMetrics} 记失败指标 + WARN 日志。不用本地默认值伪造结论（R5）。</p>
 *
 * <p><b>不复活已停用/已删除（R7）</b>：写前读库内既有状态，只有 {@code ACTIVE} 行参与覆盖写；
 * {@code DISABLED} / {@code DELETED} 行被跳过并计入 {@code skippedInactive}（关闭个性化与删除画像的
 * 语义由 4.x 负责）。</p>
 *
 * <p><b>租约（R3 / design Risks）</b>：租约键 = 账户 + 运行日（{@link HabitRecomputeLeaseKey}）；
 * 抢不到即跳过（后到者）；无论成功、失败还是无数据，收尾都<b>按持有者校验</b>释放租约。</p>
 *
 * <p><b>无 Spring 注解</b>：本类是应用层纯对象，Bean 由 {@code config/ProfileHabitConfiguration}
 * 显式暴露（07 号 §2.5：应用层不引装配注解），因此不连 AICORE / Redis 也能单测。</p>
 */
public class HabitRecomputeService {

    private static final Logger log = LoggerFactory.getLogger(HabitRecomputeService.class);

    /** 账户号 API 前缀（{@code er.md} §6.1：内部 bigint ↔ 对外 {@code acc_} 前缀字符串）。 */
    private static final String ACCOUNT_PREFIX = "acc_";

    /** 样本来源：M1 无交易数据，如实标 {@code BEHAVIOR}（spec「无交易期样本来源如实标注」）。 */
    static final String SAMPLE_SOURCE_BEHAVIOR = "BEHAVIOR";

    private final HabitRecomputeDao dao;

    private final HabitSummaryPort aicorePort;

    private final HabitRecomputeLease lease;

    private final HabitRecomputeMetrics metrics;

    private final int windowDays;

    private final int minSampleCount;

    private final String leaseKeyPrefix;

    private final Duration leaseTtl;

    private final String instanceId;

    /**
     * @param dao            数据访问（读窗口聚合、读既有结论、写覆盖）
     * @param aicorePort     AICORE 习惯计算端口（无状态计算方）
     * @param lease          租约（Redis 实现或多副本不安全的进程内兜底）
     * @param metrics        失败指标（计数 + 固定字段 WARN）
     * @param windowDays     滚动窗口天数（缺省 90，随请求下发）
     * @param minSampleCount 最小样本量（缺省 20，随请求下发）
     * @param leaseKeyPrefix 租约键前缀（缺省 {@code profile:habit:recompute}）
     * @param leaseTtl       租约 TTL（到期自动释放，避免崩溃后永久占用）
     * @param instanceId     实例标识（租约持有者前缀）
     */
    public HabitRecomputeService(HabitRecomputeDao dao,
                                 HabitSummaryPort aicorePort,
                                 HabitRecomputeLease lease,
                                 HabitRecomputeMetrics metrics,
                                 int windowDays,
                                 int minSampleCount,
                                 String leaseKeyPrefix,
                                 Duration leaseTtl,
                                 String instanceId) {
        this.dao = Objects.requireNonNull(dao, "dao");
        this.aicorePort = Objects.requireNonNull(aicorePort, "aicorePort");
        this.lease = Objects.requireNonNull(lease, "lease");
        this.metrics = Objects.requireNonNull(metrics, "metrics");
        if (windowDays < 1) {
            throw new IllegalArgumentException("习惯重算窗口天数必须 ≥1，实际 " + windowDays);
        }
        if (minSampleCount < 1) {
            throw new IllegalArgumentException("习惯最小样本量必须 ≥1，实际 " + minSampleCount);
        }
        this.windowDays = windowDays;
        this.minSampleCount = minSampleCount;
        this.leaseKeyPrefix = leaseKeyPrefix;
        this.leaseTtl = leaseTtl == null ? Duration.ofHours(1) : leaseTtl;
        this.instanceId = instanceId;
    }

    /**
     * 重算一个账户的习惯与因素结论。
     *
     * @param accountId 账户 ID
     * @param mode      本次模式（每日增量 / 每周全量；只影响日志与调度计数，算法窗口相同）
     * @param runDate   调度运行日（租约键的日期维度；窗口结束日 = 运行日 - 1）
     * @return 结局（成功 / 租约跳过 / 无数据跳过 / 失败）
     */
    public HabitRecomputeOutcome recompute(long accountId, HabitRecomputeMode mode, LocalDate runDate) {
        Objects.requireNonNull(mode, "mode");
        Objects.requireNonNull(runDate, "runDate");

        String leaseKey = HabitRecomputeLeaseKey.of(leaseKeyPrefix, accountId, runDate);
        String owner = HabitRecomputeLeaseKey.owner(instanceId, UUID.randomUUID().toString());
        if (!lease.tryAcquire(leaseKey, owner, leaseTtl)) {
            log.info("习惯重算跳过：同账户同日已有执行者 [accountId={} mode={} runDate={}]",
                    accountId, mode.code(), runDate);
            return HabitRecomputeOutcome.skippedByLease(accountId, mode);
        }
        try {
            LocalDate periodEnd = HabitRecomputeWindow.periodEnd(runDate);
            LocalDate periodStart = HabitRecomputeWindow.periodStart(runDate, windowDays);
            List<BehaviorDailyAgg> rows = dao.dailyAggWindow(accountId, periodStart, periodEnd);
            if (rows.isEmpty()) {
                // 窗口内没有行为聚合：不调 AICORE（不硬凑结论），也不动上一版
                log.info("习惯重算跳过：窗口内无行为聚合 [accountId={} mode={} window={}~{}]",
                        accountId, mode.code(), periodStart, periodEnd);
                return HabitRecomputeOutcome.skippedNoData(accountId, mode);
            }
            HabitSummaryResult summary;
            try {
                summary = aicorePort.summarize(request(accountId, periodStart, periodEnd, rows));
            } catch (AicoreUnavailableException e) {
                // R2：失败保留上一版——不进入写事务，只记失败指标（metrics 内是固定字段 WARN）
                metrics.failed(e.reason(), accountId, mode, e.getMessage());
                return HabitRecomputeOutcome.failed(accountId, mode, e.reason());
            }
            return writeBack(accountId, mode, summary);
        } finally {
            // R3：释放必须校验持有者，绝不无条件 DEL（避免误删后到者的租约）
            lease.release(leaseKey, owner);
        }
    }

    /**
     * 覆盖写一次重算结果（同一事务写习惯与因素）。
     *
     * <p>{@code isEmpty=true}（样本不足）时不写任何行：AICORE 按契约回空数组，PROFILE 不硬凑、
     * 也不清空既有结论（覆盖写的语义是「把本次结论写成当前结论」，不是「删掉上次的」）。</p>
     */
    private HabitRecomputeOutcome writeBack(long accountId, HabitRecomputeMode mode, HabitSummaryResult summary) {
        if (summary.isEmpty()) {
            log.info("习惯重算完成但样本不足，保留上一版结论 [accountId={} mode={} windowDays={}]",
                    accountId, mode.code(), summary.windowDays());
            return new HabitRecomputeOutcome(accountId, mode, HabitRecomputeStatus.SUCCEEDED,
                    0, 0, 0, 0, true, null);
        }
        LocalDateTime computedAt = LocalDateTime.ofInstant(
                summary.computedAt() == null ? Instant.now() : summary.computedAt(), ZoneOffset.UTC);

        Map<String, String> habitStatuses = statusesOfHabits(accountId);
        Map<String, String> factorStatuses = statusesOfFactors(accountId);

        List<ProfileHabit> habits = new ArrayList<>();
        int habitsSkipped = 0;
        for (HabitConclusionItem item : summary.habits()) {
            String key = habitKey(item.habitType(), item.topicKey());
            if (isInactive(habitStatuses.get(key))) {
                habitsSkipped++;
                continue;
            }
            habits.add(toHabit(accountId, item, summary.sampleSource(), computedAt));
        }
        List<ProfileHabitFactor> factors = new ArrayList<>();
        int factorsSkipped = 0;
        for (HabitFactorItem item : summary.factors()) {
            if (isInactive(factorStatuses.get(item.factorCode()))) {
                factorsSkipped++;
                continue;
            }
            factors.add(toFactor(accountId, item, computedAt));
        }

        if (!habits.isEmpty() || !factors.isEmpty()) {
            dao.inWriteTransaction(mappers -> {
                for (ProfileHabit habit : habits) {
                    mappers.habit().upsert(habit);
                }
                for (ProfileHabitFactor factor : factors) {
                    mappers.factor().upsert(factor);
                }
                return Boolean.TRUE;
            });
        }
        log.info("习惯重算完成 [accountId={} mode={} habits={} factors={} skippedInactive={}/{}]",
                accountId, mode.code(), habits.size(), factors.size(), habitsSkipped, factorsSkipped);
        return new HabitRecomputeOutcome(accountId, mode, HabitRecomputeStatus.SUCCEEDED,
                habits.size(), factors.size(), habitsSkipped, factorsSkipped, false, null);
    }

    /** 库内已有习惯行的状态表（键 = {@code habitType|topicKey}）；空库返回空表。 */
    private Map<String, String> statusesOfHabits(long accountId) {
        List<ProfileHabit> existing = dao.habitsOf(accountId);
        Map<String, String> statuses = new HashMap<>();
        for (ProfileHabit habit : existing) {
            statuses.put(habitKey(habit.getHabitType(), habit.getTopicKey()), habit.getStatus());
        }
        return statuses;
    }

    /** 库内已有因素行的状态表（键 = {@code factorCode}）；空库返回空表。 */
    private Map<String, String> statusesOfFactors(long accountId) {
        List<ProfileHabitFactor> existing = dao.factorsOf(accountId);
        Map<String, String> statuses = new HashMap<>();
        for (ProfileHabitFactor factor : existing) {
            statuses.put(factor.getFactorCode(), factor.getStatus());
        }
        return statuses;
    }

    /** 库内无该行（{@code null}）= 可写；有行则只有 {@code ACTIVE} 可覆盖（R7：不复活）。 */
    private static boolean isInactive(String status) {
        return status != null && !HabitStatus.overwritable(status);
    }

    private static String habitKey(String habitType, String topicKey) {
        return habitType + "|" + topicKey;
    }

    private ProfileHabit toHabit(long accountId, HabitConclusionItem item, String sampleSource, LocalDateTime computedAt) {
        ProfileHabit habit = new ProfileHabit();
        // AICORE 发号原样落库（design D4：PROFILE 不重新发号）
        habit.setHabitId(item.habitId());
        habit.setAccountId(accountId);
        habit.setHabitType(item.habitType());
        habit.setTopicKey(item.topicKey());
        habit.setWeight(item.weight());
        habit.setConfidence(item.confidence());
        habit.setSampleCount(item.sampleCount());
        habit.setSampleSource(sampleSource == null || sampleSource.isBlank() ? SAMPLE_SOURCE_BEHAVIOR : sampleSource);
        habit.setEvidence(HabitJson.evidence(item.evidence()));
        habit.setStatus(HabitStatus.ACTIVE.name());
        // first_seen_at 只在插入时生效（upsert 的 UPDATE 列不含它，保留首次观测时间）
        habit.setFirstSeenAt(computedAt);
        habit.setLastSeenAt(computedAt);
        habit.setUpdatedAt(computedAt);
        return habit;
    }

    private ProfileHabitFactor toFactor(long accountId, HabitFactorItem item, LocalDateTime computedAt) {
        ProfileHabitFactor factor = new ProfileHabitFactor();
        // AICORE 发号原样落库（design D4）
        factor.setFactorId(item.factorId());
        factor.setAccountId(accountId);
        factor.setFactorCode(item.factorCode());
        factor.setWeight(item.weight());
        factor.setSampleCount(item.sampleCount());
        factor.setConfidence(item.confidence());
        factor.setEvidence(HabitJson.evidence(item.evidence()));
        factor.setStatus(HabitStatus.ACTIVE.name());
        factor.setLastEvidenceAt(computedAt);
        factor.setUpdatedAt(computedAt);
        return factor;
    }

    private HabitSummaryCommand request(long accountId, LocalDate periodStart, LocalDate periodEnd,
                                       List<BehaviorDailyAgg> rows) {
        List<HabitSummaryCommand.DailyAgg> items = new ArrayList<>(rows.size());
        for (BehaviorDailyAgg row : rows) {
            items.add(new HabitSummaryCommand.DailyAgg(
                    row.getStatDate(),
                    row.getEventType(),
                    row.getCategoryCode(),
                    row.getEventCount(),
                    row.getDwellSeconds(),
                    row.getPriceBand(),
                    HabitJson.factorSnapshot(row.getFactorSnapshot())));
        }
        return new HabitSummaryCommand(
                ACCOUNT_PREFIX + accountId,
                periodStart,
                periodEnd,
                SAMPLE_SOURCE_BEHAVIOR,
                windowDays,
                minSampleCount,
                items);
    }

    /** 失败指标（供调度汇总读取，不暴露给控制器）。 */
    public HabitRecomputeMetrics metrics() {
        return metrics;
    }
}