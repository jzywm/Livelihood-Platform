package com.msz.profile.pojo.bo;

import com.msz.profile.domain.model.HabitRecomputeMode;
import java.time.LocalDate;

/**
 * 一批重算（每日增量 / 每周全量）的汇总结局：调度侧只记一条日志、不逐账户刷屏。
 *
 * @param mode                 本次模式
 * @param runDate              调度运行日（租约键的日期维度）
 * @param periodStart          送给 AICORE 的窗口起始日（含）
 * @param periodEnd            送给 AICORE 的窗口结束日（含）
 * @param candidates           可重算的候选账户数（窗口内有行为聚合<b>且</b>个性化未关闭的账户；
 *                             关闭个性化 / 已删除画像的账户不计入，见任务 4.3 / R4）
 * @param succeeded            成功重算的账户数
 * @param skippedByLease       因租约被占跳过的账户数（同一账户同一天的后到者）
 * @param skippedNoData        因窗口内无数据跳过的账户数
 * @param failed               AICORE 不可用而失败的账户数（既有结论保留）
 * @param habitsWritten        本批写入的习惯行数
 * @param factorsWritten       本批写入的因素行数
 */
public record HabitRecomputeBatchSummary(
        HabitRecomputeMode mode,
        LocalDate runDate,
        LocalDate periodStart,
        LocalDate periodEnd,
        int candidates,
        int succeeded,
        int skippedByLease,
        int skippedNoData,
        int failed,
        int habitsWritten,
        int factorsWritten) {
}