package com.msz.profile.pojo.vo;

/**
 * 一条画像操作审计视图（{@code AuditPage.list[]}，契约 {@code openapi.yaml} 的 {@code AuditItem}：
 * 必填 {@code auditId} / {@code action} / {@code at}，{@code detail} 可选）。
 *
 * <p><b>字段口径</b></p>
 * <ul>
 *   <li>{@code auditId}：审计记录号，{@code er.md} §6.3「雪花 ID，API 输出 {@code aud_} 前缀字符串」，
 *       形如 {@code aud_1234567890123456789}（前缀 + 十进制，与 CRED {@code BusinessNo} 的
 *       "前缀 + 主键" 口径一致）；</li>
 *   <li>{@code action}：操作类型 {@code VIEW/UPDATE/AUTH/OPT_OUT/DELETE}（{@code er.md} §6.3 枚举）；</li>
 *   <li>{@code detail}：操作明细（如「撤回行为数据授权」）；</li>
 *   <li>{@code at}：操作时间（ISO-8601 UTC 文本，形如 {@code 2026-09-01T10:00:00Z}）。</li>
 * </ul>
 *
 * <p>本视图不含 {@code accountId} / {@code snapshot}：越权已由端点拒绝，快照是内部留痕（
 * {@code er.md} §6.3「脱敏存储」），不对前端输出。</p>
 *
 * @param auditId 审计记录号（{@code aud_} 前缀 + 十进制雪花 ID）
 * @param action  操作类型
 * @param detail  操作明细
 * @param at      操作时间（ISO-8601 UTC 文本）
 */
public record AuditItemView(String auditId, String action, String detail, String at) {
}