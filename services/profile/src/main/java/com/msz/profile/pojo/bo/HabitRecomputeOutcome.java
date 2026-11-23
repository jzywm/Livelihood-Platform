package com.msz.profile.pojo.bo;

import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.domain.model.HabitRecomputeStatus;

/**
 * 单账户一次重算的结局（应用层内部流转，不对外输出）。
 *
 * <p><b>为什么带计数而不是布尔</b>：调度侧要按「成功 / 跳过（租约）/ 跳过（无数据）/ 失败」分别计数，
 * 运维与用例都要能从结局读出「写了多少行、跳过多少行」——这是 R1「覆盖写」与 R7「不复活」的可观测面。</p>
 *
 * @param accountId            账户 ID
 * @param mode                 本次模式（每日增量 / 每周全量）
 * @param status               结局状态位
 * @param habitsWritten        实际写入（新增或覆盖）的 {@code profile_habit} 行数
 * @param factorsWritten       实际写入（新增或覆盖）的 {@code profile_habit_factor} 行数
 * @param habitsSkippedInactive 因库内已 {@code DISABLED/DELETED} 而<b>未覆盖</b>的习惯行数（R7）
 * @param factorsSkippedInactive 因库内已 {@code DISABLED/DELETED} 而<b>未覆盖</b>的因素行数（R7）
 * @param isEmpty              AICORE 是否判定样本不足
 * @param failureReason        失败原因（仅 {@code FAILED} 时有值）
 */
public record HabitRecomputeOutcome(
        long accountId,
        HabitRecomputeMode mode,
        HabitRecomputeStatus status,
        int habitsWritten,
        int factorsWritten,
        int habitsSkippedInactive,
        int factorsSkippedInactive,
        boolean isEmpty,
        HabitFailureReason failureReason) {

    /** 租约被占：后到者跳过（design Risks）。 */
    public static HabitRecomputeOutcome skippedByLease(long accountId, HabitRecomputeMode mode) {
        return new HabitRecomputeOutcome(accountId, mode, HabitRecomputeStatus.SKIPPED_LEASE, 0, 0, 0, 0, false, null);
    }

    /** 窗口内无行为聚合：不调 AICORE、不动既有结论。 */
    public static HabitRecomputeOutcome skippedNoData(long accountId, HabitRecomputeMode mode) {
        return new HabitRecomputeOutcome(accountId, mode, HabitRecomputeStatus.SKIPPED_NO_DATA, 0, 0, 0, 0, false, null);
    }

    /**
     * AICORE 不可用：保留上一版结论，只记失败指标（spec「计算失败保留上一版结论」）。
     *
     * @param accountId     账户 ID
     * @param mode          本次模式
     * @param failureReason 失败原因分类
     * @return 失败结局（写入数恒 0）
     */
    public static HabitRecomputeOutcome failed(long accountId, HabitRecomputeMode mode, HabitFailureReason failureReason) {
        return new HabitRecomputeOutcome(accountId, mode, HabitRecomputeStatus.FAILED, 0, 0, 0, 0, false, failureReason);
    }
}