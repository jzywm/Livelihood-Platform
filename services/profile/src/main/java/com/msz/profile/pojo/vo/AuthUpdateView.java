package com.msz.profile.pojo.vo;

/**
 * 数据源授权切换的结果视图（{@code PUT /profile/auth} 的 {@code Envelope.data}）。
 *
 * <p>字段严格取 {@code openapi.yaml} 的 {@code AuthUpdateResult}：必填 {@code source} /
 * {@code authorized} / {@code updatedAt}。授权状态的最新值以随后的 {@code GET /profile/me}
 * 的 {@code sources[]} 为准（本视图不内联整份来源列表，避免同一响应出现两套授权口径）。</p>
 *
 * @param source     数据源类型（REALNAME / RESUME / BEHAVIOR / REVIEW / PURCHASE / MANUAL 之一）
 * @param authorized 切换后的授权状态（true 授权 / false 撤回）
 * @param updatedAt  本次变更时间（ISO-8601 UTC 文本，形如 {@code 2026-09-01T10:00:00Z}）
 */
public record AuthUpdateView(String source, boolean authorized, String updatedAt) {
}