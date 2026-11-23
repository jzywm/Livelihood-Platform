package com.msz.profile.application.profile;

import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.domain.model.HabitRecomputeStatus;
import com.msz.profile.domain.support.HabitRecomputeWindow;
import com.msz.profile.pojo.bo.HabitRecomputeBatchSummary;
import com.msz.profile.pojo.bo.HabitRecomputeOutcome;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.repository.HabitRecomputeDao;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 习惯重算的两档批任务入口（任务 3.3；design D7：每日 02:00 增量 + 每周日全量）。
 *
 * <p><b>职责只有三件</b>（R4）：</p>
 * <ol>
 *   <li>取待重算账户——候选来自 {@code behavior_daily_agg}（窗口/当天有聚合行的账户，
 *       {@link HabitRecomputeDao#accountsWithAgg}），再按个性化开关过滤（任务 4.3 / R4：
 *       {@code auth_status=DISABLED} 或画像已删除的账户<b>不重算</b>，否则关闭个性化后仍会被
 *       AICORE 重算并写回 {@code ACTIVE}）；</li>
 *   <li>逐个调 {@link HabitRecomputeService#recompute}；</li>
 *   <li>汇总计数（成功 / 租约跳过 / 无数据 / 失败）。</li>
 * </ol>
 * 重算逻辑本身（租约、AICORE 调用、覆盖写）全在 Service 里，可脱离调度独立单测。
 *
 * <p><b>两档的差别只有候选范围</b>：</p>
 * <ul>
 *   <li>{@link #runDaily}（每日增量）：候选 = 窗口结束日（运行日 - 1）当天有聚合行的账户；</li>
 *   <li>{@link #runFull}（每周全量）：候选 = 整个滚动窗口内有聚合行的账户（纠正漂移）。</li>
 * </ul>
 * 两档送给 AICORE 的计算窗口相同（design D3：算法口径只归 AICORE）；同一账户同一天两档都触发时，
 * 由「账户 + 日期」租约让后到者跳过（design Risks）。
 *
 * <p><b>单账户异常不终止整批</b>：一个账户的意外异常只计入失败并记日志，其余账户继续——
 * 02:00 的批任务不应因为一个脏数据账户而整批停摆。</p>
 *
 * <p><b>无 Spring 注解</b>：纯应用对象，Bean 由 {@code config/ProfileHabitConfiguration} 暴露。</p>
 */
public class HabitRecomputeBatch {

    private static final Logger log = LoggerFactory.getLogger(HabitRecomputeBatch.class);

    private final HabitRecomputeDao dao;

    private final HabitRecomputeService service;

    private final int windowDays;

    private final int incrementalLookbackDays;

    /**
     * @param dao                    数据访问（枚举候选取自 {@code behavior_daily_agg}）
     * @param service                单账户重算用例
     * @param windowDays             滚动窗口天数（与送给 AICORE 的窗口一致，缺省 90）
     * @param incrementalLookbackDays 每日增量覆盖的「最近有聚合行」天数（缺省 1 = 只看窗口结束日当天）
     */
    public HabitRecomputeBatch(HabitRecomputeDao dao,
                               HabitRecomputeService service,
                               int windowDays,
                               int incrementalLookbackDays) {
        this.dao = Objects.requireNonNull(dao, "dao");
        this.service = Objects.requireNonNull(service, "service");
        if (windowDays < 1) {
            throw new IllegalArgumentException("习惯重算窗口天数必须 ≥1，实际 " + windowDays);
        }
        if (incrementalLookbackDays < 1) {
            throw new IllegalArgumentException("每日增量回看天数必须 ≥1，实际 " + incrementalLookbackDays);
        }
        this.windowDays = windowDays;
        this.incrementalLookbackDays = incrementalLookbackDays;
    }

    /**
     * 每日增量：只重算「窗口结束日（运行日 - 1）当天有新增行为聚合」的账户。
     *
     * @param runDate 调度运行日
     * @return 本批汇总结局
     */
    public HabitRecomputeBatchSummary runDaily(LocalDate runDate) {
        Objects.requireNonNull(runDate, "runDate");
        LocalDate periodEnd = HabitRecomputeWindow.periodEnd(runDate);
        LocalDate candidateFrom = periodEnd.minusDays(incrementalLookbackDays - 1L);
        return run(HabitRecomputeMode.DAILY_INCREMENTAL, runDate, candidateFrom, periodEnd);
    }

    /**
     * 每周全量：重算整个滚动窗口内有行为聚合的账户（纠正漂移）。
     *
     * @param runDate 调度运行日
     * @return 本批汇总结局
     */
    public HabitRecomputeBatchSummary runFull(LocalDate runDate) {
        Objects.requireNonNull(runDate, "runDate");
        LocalDate periodEnd = HabitRecomputeWindow.periodEnd(runDate);
        LocalDate candidateFrom = HabitRecomputeWindow.periodStart(runDate, windowDays);
        return run(HabitRecomputeMode.WEEKLY_FULL, runDate, candidateFrom, periodEnd);
    }

    private HabitRecomputeBatchSummary run(HabitRecomputeMode mode, LocalDate runDate,
                                           LocalDate candidateFrom, LocalDate candidateTo) {
        List<Long> accountsWithAgg = dao.accountsWithAgg(candidateFrom, candidateTo);
        // 任务 4.3 / R4：关闭个性化（auth_status=DISABLED）或画像已删除的账户从候选里剔除，
        // 不调 AICORE、不写回 ACTIVE（3.x 的 overwritable 只保护已有行，挡不住新建行）
        List<Long> accounts = eligibleAccounts(accountsWithAgg);
        int skippedPersonalizationOff = accountsWithAgg.size() - accounts.size();
        int succeeded = 0;
        int skippedByLease = 0;
        int skippedNoData = 0;
        int failed = 0;
        int habitsWritten = 0;
        int factorsWritten = 0;
        for (Long accountId : accounts) {
            if (accountId == null) {
                continue;
            }
            HabitRecomputeOutcome outcome;
            try {
                outcome = service.recompute(accountId, mode, runDate);
            } catch (RuntimeException e) {
                // 单账户异常不终止整批：既有结论不受影响（失败分支从不写库），本账户记失败
                failed++;
                log.error("习惯重算单账户异常，已跳过并保留其上一版结论 [accountId={} mode={}]",
                        accountId, mode.code(), e);
                continue;
            }
            switch (outcome.status()) {
                case SUCCEEDED -> {
                    succeeded++;
                    habitsWritten += outcome.habitsWritten();
                    factorsWritten += outcome.factorsWritten();
                }
                case SKIPPED_LEASE -> skippedByLease++;
                case SKIPPED_NO_DATA -> skippedNoData++;
                case FAILED -> failed++;
                default -> throw new IllegalStateException("未知重算结局: " + outcome.status());
            }
            if (outcome.status() == HabitRecomputeStatus.FAILED) {
                log.info("习惯重算失败已计入指标 [accountId={} reason={}]",
                        accountId, outcome.failureReason());
            }
        }
        LocalDate periodEnd = HabitRecomputeWindow.periodEnd(runDate);
        LocalDate periodStart = HabitRecomputeWindow.periodStart(runDate, windowDays);
        HabitRecomputeBatchSummary summary = new HabitRecomputeBatchSummary(
                mode, runDate, periodStart, periodEnd, accounts.size(),
                succeeded, skippedByLease, skippedNoData, failed, habitsWritten, factorsWritten);
        log.info("习惯重算批次完成 [mode={} runDate={} window={}~{} candidates={} skippedPersonalizationOff={} "
                        + "succeeded={} skippedLease={} skippedNoData={} failed={} habits={} factors={}]",
                mode.code(), runDate, periodStart, periodEnd, accounts.size(), skippedPersonalizationOff,
                succeeded, skippedByLease, skippedNoData, failed, habitsWritten, factorsWritten);
        return summary;
    }

    /**
     * 候选账户按个性化开关过滤（任务 4.3 / R4）。
     *
     * <p>判据只有一份实现：{@link PersonalizationPolicy#isPersonalized(Profile)}（{@code status=ACTIVE}
     * 且 {@code auth_status=ENABLED}；无画像行按列默认视为生效）。关闭个性化后习惯与因素已置
     * {@code DISABLED}，若仍把这些账户外送 AICORE，重算会覆盖或新建 {@code ACTIVE} 行，
     * 直接违背「关闭个性化 → 停止重算」。</p>
     *
     * @param accounts 窗口内有行为聚合的账户（可含 {@code null}）
     * @return 可重算的账户（保持原顺序）
     */
    private List<Long> eligibleAccounts(List<Long> accounts) {
        List<Long> present = new ArrayList<>(accounts.size());
        for (Long accountId : accounts) {
            if (accountId != null) {
                present.add(accountId);
            }
        }
        Map<Long, Profile> profiles = new HashMap<>();
        for (Profile profile : dao.profilesOf(present)) {
            profiles.put(profile.getAccountId(), profile);
        }
        List<Long> eligible = new ArrayList<>(present.size());
        for (Long accountId : present) {
            if (PersonalizationPolicy.isPersonalized(profiles.get(accountId))) {
                eligible.add(accountId);
            }
        }
        return eligible;
    }
}