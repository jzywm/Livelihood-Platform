package com.msz.profile.pojo.vo;

/**
 * 删除画像的结果视图（{@code DELETE /profile/me} 的 {@code Envelope.data}，任务 4.2）。
 *
 * <p><b>字段口径（以契约为准）</b>：{@code openapi.yaml} 的 {@code ProfileDeleteResult} 必填
 * {@code status} + {@code cleanupDays}，其中 {@code cleanupDays=30} 是「衍生数据 30 天内清理」的
 * 期限天数（{@code er.md} §6.1 {@code cleanup_deadline = deleted_at + 30 天}）。</p>
 *
 * <p><b>附加期限时间戳</b>：任务 4.2 要求删除响应<b>含</b>
 * {@code cleanup_deadline = deleted_at + 30 天} 的具体时刻，而契约的 {@code cleanupDays} 只是天数，
 * 无法表达「从哪一天起算」。因此本视图在契约字段之外增加 camelCase 的
 * {@code cleanupDeadline}（ISO-8601 UTC 文本，与库内 {@code cleanup_deadline} 同值）；
 * 属<b>加字段、不改契约既有字段</b>，已登记 DEVIATION（契约缺口由父侧收口）。</p>
 *
 * <p>软删不物理删（{@code er.md} §3/§7.1）：状态置 {@code DELETED}、写 {@code deleted_at} 与
 * {@code cleanup_deadline}，基本功能不受影响。</p>
 *
 * @param status          画像状态（恒为 {@code DELETED}）
 * @param cleanupDays     衍生数据清理期限（天，恒为 30）
 * @param cleanupDeadline 清理期限的具体时刻（ISO-8601 UTC 文本；{@code deleted_at + 30 天}）
 */
public record ProfileDeleteView(String status, int cleanupDays, String cleanupDeadline) {
}