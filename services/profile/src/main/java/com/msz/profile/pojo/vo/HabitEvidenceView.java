package com.msz.profile.pojo.vo;

/**
 * 一条可解释证据的视图（{@code GET /profile/me/habits} 的 {@code habits[].evidence[]} /
 * {@code factors[].evidence[]}，契约 {@code HabitEvidence}）。
 *
 * <p><b>只放结构化说明与时间点</b>：不含对话原文、不含人格推断标签（spec「记录不含人格标签」）。</p>
 *
 * <p><b>{@code subjectType} 恒为 {@code null}</b>：{@code er.md} §6.6 / §6.7 的 {@code evidence} 列
 * 只落 {@code {summary, occurredAt}}（3.x 写入侧口径），库内没有标的信息，因此这里不臆造
 * {@code CATEGORY} / {@code ITEM} / {@code SUPPLIER}——契约该字段本就可选。</p>
 *
 * @param summary    可读说明（如「近 90 天内 11 次在同类中选择了溯源链完整的选项」）
 * @param occurredAt 证据发生时间（ISO-8601 UTC 文本；缺失为 {@code null}）
 * @param subjectType 证据标的类型（当前数据模型不落该字段，恒 {@code null}）
 */
public record HabitEvidenceView(String summary, String occurredAt, String subjectType) {
}