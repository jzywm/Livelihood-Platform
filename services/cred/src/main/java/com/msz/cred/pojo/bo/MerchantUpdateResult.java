package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;

/**
 * 档案维护结果（{@code merchantId} 带 {@code m_} 前缀；{@code updatedAt} 为本次写库留痕时间）。
 */
public record MerchantUpdateResult(String merchantId, LocalDateTime updatedAt) {
}