package com.msz.cred.pojo.vo;

/**
 * 商户入驻受理视图（契约 {@code MerchantSubmitResult}，openapi.yaml:633-645）。
 *
 * <p>{@code merchantId} 为 {@code m_} 前缀业务号（design D4），{@code auditStatus} 取值
 * {@code PENDING/APPROVED/REJECTED}。</p>
 */
public record MerchantSubmitView(String merchantId, String auditStatus) {
}