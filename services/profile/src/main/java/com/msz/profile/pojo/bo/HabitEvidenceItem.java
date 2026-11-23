package com.msz.profile.pojo.bo;

/**
 * 一条可解释证据（契约两侧共用的最小形态）。
 *
 * <p><b>为什么一个类承载两侧</b>：AICORE 的 {@code habits[].evidence[]} 有 {@code summary} 与可选
 * {@code occurredAt}，{@code factors[].evidence[]} 只有 {@code summary}——两边字段集是子集关系，
 * 用同一个载体、缺失侧为 {@code null} 即可，不必复制两份。</p>
 *
 * <p><b>不含对话原文、不含人格标签</b>：只放结构化说明与时间点（spec「记录不含人格标签」）。</p>
 *
 * @param summary    可读说明（如「近 90 天内 11 次在同类中选择了溯源链完整的选项」）
 * @param occurredAt 证据时间点（ISO-8601 文本，原样保留 AICORE 下发值；缺失为 {@code null}）
 */
public record HabitEvidenceItem(String summary, String occurredAt) {
}