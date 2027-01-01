package com.msz.cred.pojo.dto;

/**
 * 商户核验审核请求体（契约 {@code MerchantReviewRequest}，openapi.yaml:739 起）。
 *
 * <p>{@code action} 必填，取值 {@code APPROVE}/{code REJECT}（大小写不敏感、去首尾空白）；
 * {@code reason} 在 {@code action=REJECT} 时必填且不超过 255 字，{@code APPROVE} 时忽略。</p>
 */
public record MerchantReviewRequest(String action, String reason) {
}
