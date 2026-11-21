package com.msz.cred.pojo.dto;

/**
 * 未成年人禁入承诺入参（CRED-08，契约 {@code CommitmentUpdateRequest}，openapi.yaml:904-915）。
 *
 * <p>{@code commit} 契约 {@code required}（缺失 → 1001）；{@code commit=false}（撤销）时
 * {@code reason} 必填（契约「撤销承诺时必填」；缺失 → 1001）。</p>
 */
public record CommitmentUpdateRequest(
        Boolean commit,
        String reason) {
}