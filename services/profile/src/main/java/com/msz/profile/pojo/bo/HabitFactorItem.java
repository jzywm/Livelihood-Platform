package com.msz.profile.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 一类购买影响因素权重（{@code POST /aicore/habit/summarize} 响应的 {@code factors[]} 元素，逐字段对齐契约）。
 *
 * <p><b>{@code factorId} 是 AICORE 下发值</b>：{@code fac_} + UUID，PROFILE 原样写进
 * {@code profile_habit_factor.factor_id}，<b>不重新发号</b>（design D4）。</p>
 *
 * <p><b>只进排序、不进定价</b>：权重只用于推荐排序叠加（spec「习惯权重只进排序不进定价」）。</p>
 *
 * @param factorId    因素号（AICORE 发号，原样落库）
 * @param factorCode  十类因素码之一（唯一码表，design D5）
 * @param weight      权重 0~1
 * @param confidence  置信度 0~1
 * @param sampleCount 参与统计的决策次数
 * @param evidence    证据（≤3 条，只有 summary；可空）
 */
public record HabitFactorItem(
        String factorId,
        String factorCode,
        BigDecimal weight,
        BigDecimal confidence,
        int sampleCount,
        List<HabitEvidenceItem> evidence) {

    /** 证据恒用不可变副本（空 → 空列表）。 */
    public HabitFactorItem {
        evidence = evidence == null ? List.of() : List.copyOf(evidence);
    }
}