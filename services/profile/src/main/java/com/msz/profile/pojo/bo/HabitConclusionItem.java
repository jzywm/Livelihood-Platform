package com.msz.profile.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 一条习惯结论（{@code POST /aicore/habit/summarize} 响应的 {@code habits[]} 元素，逐字段对齐契约）。
 *
 * <p><b>{@code habitId} 是 AICORE 下发值</b>：{@code hab_} + UUID，PROFILE 原样写进
 * {@code profile_habit.habit_id}，<b>不重新发号</b>（design D4）。</p>
 *
 * <p><b>不存人格标签</b>：只有权重、样本量、置信度与可解释证据（spec「记录不含人格标签」）。</p>
 *
 * @param habitId     习惯号（AICORE 发号，原样落库）
 * @param habitType   习惯类型六类之一
 * @param topicKey    习惯主题键（品类码 / 价格带 / 时段 / 供应商 / 渠道）
 * @param weight      习惯权重 0~1
 * @param confidence  置信度 0~1
 * @param sampleCount 支撑样本量
 * @param evidence    证据（≤3 条；可空）
 */
public record HabitConclusionItem(
        String habitId,
        String habitType,
        String topicKey,
        BigDecimal weight,
        BigDecimal confidence,
        int sampleCount,
        List<HabitEvidenceItem> evidence) {

    /** 证据恒用不可变副本（空 → 空列表）。 */
    public HabitConclusionItem {
        evidence = evidence == null ? List.of() : List.copyOf(evidence);
    }
}