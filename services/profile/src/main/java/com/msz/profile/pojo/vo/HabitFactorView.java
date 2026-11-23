package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 一条购买影响因素权重的视图（契约 {@code HabitFactor}，{@code GET /profile/me/habits} 的
 * {@code factors[]}）。
 *
 * <p><b>只进排序、不进定价</b>：{@code weight} 只用于推荐排序叠加，<b>不得</b>进入任何定价计算或价格
 * 展示（spec「习惯权重只进排序不进定价」/ R-07；物理隔离，本视图不含任何价格字段）。</p>
 *
 * <p><b>不输出的库内列</b>：{@code status} / {@code deleted_at} / {@code cleanup_deadline} /
 * {@code factors_json} / {@code account_id}（R1：只返回契约声明的字段）。</p>
 *
 * @param factorId       因素号（{@code fac_} 前缀，AICORE 产出、本服务原样落库）
 * @param factorCode     十类因素码（{@code PRICE} / {@code CREDIT} / {@code TRACE} / {@code REVIEW} /
 *                       {@code DELIVERY} / {@code BRAND} / {@code PROMO} / {@code SPEC} /
 *                       {@code FRESHNESS} / {@code CERT}）
 * @param weight         该因素在该用户决策中的影响权重 0~1（只进排序、不进定价）
 * @param confidence     置信度 0~1（样本不足示弱）
 * @param sampleCount    参与统计的决策次数
 * @param evidence       典型对比证据（可解释、不含对话原文）
 * @param lastEvidenceAt 最近一次证据时间（ISO-8601 UTC 文本；缺失为 {@code null}）
 */
public record HabitFactorView(
        String factorId,
        String factorCode,
        double weight,
        double confidence,
        int sampleCount,
        List<HabitEvidenceView> evidence,
        String lastEvidenceAt) {
}