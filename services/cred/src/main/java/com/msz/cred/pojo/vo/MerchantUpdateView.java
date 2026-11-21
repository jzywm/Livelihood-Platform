package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;

/**
 * 档案维护留痕视图（契约 {@code MerchantUpdateResult}，openapi.yaml:818-829）。
 *
 * <p>{@code merchantId} 带 {@code m_} 前缀；{@code updatedAt} 是本次写库的留痕时间。</p>
 */
public record MerchantUpdateView(String merchantId, LocalDateTime updatedAt) {
}