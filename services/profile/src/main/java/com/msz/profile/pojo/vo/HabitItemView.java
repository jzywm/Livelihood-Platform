package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 一条习惯结论的视图（契约 {@code HabitItem}，{@code GET /profile/me/habits} 的 {@code habits[]}）。
 *
 * <p><b>只输出权重 / 样本量 / 置信度 / 结构化证据</b>：不出现「价格敏感型」一类人格推断标签
 * （spec「记录不含人格标签」），也不出现任何价格 / 金额字段（spec「习惯权重只进排序不进定价」）。</p>
 *
 * <p><b>不输出的库内列</b>：{@code status} / {@code deleted_at} / {@code cleanup_deadline} /
 * {@code account_id} —— 生命周期与清理期限是内部状态，跨账号标识不得回显；契约也没有声明它们
 * （R1：拒绝返回契约未声明的字段）。</p>
 *
 * @param habitId     习惯号（{@code hab_} 前缀，AICORE 产出、本服务原样落库）
 * @param habitType   习惯类型（六类：{@code CATEGORY_PREF} / {@code PRICE_BAND} / {@code TIME_WINDOW} /
 *                    {@code FREQUENCY} / {@code SUPPLIER_TRUST} / {@code CHANNEL}）
 * @param topicKey    习惯主题键（品类码 / 价格带码 / 时段码 / 供应商 ID / 渠道码）
 * @param topicLabel  主题可读名（当前数据模型不落该列，恒 {@code null}；不拿 {@code topicKey} 冒充）
 * @param weight      习惯权重 0~1（仅用于推荐排序）
 * @param confidence  置信度 0~1（样本不足示弱）
 * @param sampleCount 支撑样本量（决策事件条数）
 * @param sampleSource 样本来源（{@code BEHAVIOR} / {@code PURCHASE} / {@code MIXED}，如实标注）
 * @param evidence    典型证据（可解释输出，不含对话原文；最多 3 条由写入侧保证）
 * @param lastSeenAt  最近观测时间（ISO-8601 UTC 文本；缺失为 {@code null}）
 */
public record HabitItemView(
        String habitId,
        String habitType,
        String topicKey,
        String topicLabel,
        double weight,
        double confidence,
        int sampleCount,
        String sampleSource,
        List<HabitEvidenceView> evidence,
        String lastSeenAt) {
}