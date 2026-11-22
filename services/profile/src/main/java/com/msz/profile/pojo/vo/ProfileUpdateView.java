package com.msz.profile.pojo.vo;

/**
 * 主动完善画像的结果视图（{@code PUT /profile/me} 的 {@code Envelope.data}）。
 *
 * <p>字段严格取 {@code openapi.yaml} 的 {@code ProfileUpdateResult}：必填 {@code status} /
 * {@code updatedAt}。写入后的最新内容由随后的 {@code GET /profile/me} 返回（spec Scenario
 * 「修改主动完善后立即可查」），本视图不内联整份画像，避免同一响应出现两套画像结构。</p>
 *
 * @param status    操作结果（契约枚举只有 {@code UPDATED}）
 * @param updatedAt 本次写入后的更新时间（ISO-8601 UTC 文本，形如 {@code 2026-09-01T10:00:00Z}）
 */
public record ProfileUpdateView(String status, String updatedAt) {
}