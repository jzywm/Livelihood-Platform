package com.msz.profile.pojo.vo;

/**
 * 清除本人习惯与购买影响因素的结果视图（{@code DELETE /profile/me/habits} 的 {@code Envelope.data}，
 * 契约 {@code HabitPurgeResult}）。
 *
 * <p><b>幂等</b>：重复调用返回同一结果 {@code {status: PURGED, cleanupDays: 30}}（不报错、不顺延期限）。</p>
 *
 * @param status      清除状态（唯一枚举值 {@code PURGED}）
 * @param cleanupDays 衍生数据清理期限（天，30；与 {@code er.md} §6.6 / §6.7 的
 *                    {@code cleanup_deadline = 删除日 + 30 天} 一致）
 */
public record HabitPurgeResultView(String status, int cleanupDays) {
}