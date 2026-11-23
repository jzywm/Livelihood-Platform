package com.msz.profile.pojo.bo;

import java.time.Instant;
import java.util.List;

/**
 * {@code POST /aicore/habit/summarize} 成功响应的 {@code data} 段（逐字段对齐契约，只取本服务落库所需）。
 *
 * <p><b>字段来自 AICORE，不是 PROFILE 算的</b>：本类只承载「权重 + 样本量 + 置信度 + 证据」与
 * 口径回执（{@code sampleSource} / {@code windowDays} / {@code isEmpty} / {@code computedAt}），
 * PROFILE 原样落库并如实回传 {@code sampleSource}（spec「无交易期样本来源如实标注」）。</p>
 *
 * <p><b>{@code isEmpty=true}</b>：样本不足，契约要求 {@code habits/factors} 为空数组（不硬凑）——
 * 此时覆盖写不会产生新行，既有结论保持不动。</p>
 *
 * @param accountId    被计算的账户（AICORE 原样回显，用于校验请求/响应配对）
 * @param habits       习惯结论（空数组表示样本不足）
 * @param factors      因素权重（空数组表示样本不足）
 * @param sampleSource 样本来源诚信标记（{@code BEHAVIOR / PURCHASE / MIXED}，原样落库）
 * @param computedAt   计算完成时刻（AICORE 回执，用于 {@code last_seen_at} / {@code updated_at}）
 * @param isEmpty      是否样本不足
 * @param windowDays   实际使用的窗口天数（回执便于追溯口径）
 */
public record HabitSummaryResult(
        String accountId,
        List<HabitConclusionItem> habits,
        List<HabitFactorItem> factors,
        String sampleSource,
        Instant computedAt,
        boolean isEmpty,
        int windowDays) {

    /** 两个列表恒用不可变副本（空 → 空列表，不硬凑）。 */
    public HabitSummaryResult {
        habits = habits == null ? List.of() : List.copyOf(habits);
        factors = factors == null ? List.of() : List.copyOf(factors);
    }
}