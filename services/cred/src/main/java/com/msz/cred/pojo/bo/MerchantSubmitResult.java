package com.msz.cred.pojo.bo;

/**
 * 入驻受理结果（应用层 → controller，contract {@code MerchantSubmitResult} 的业务投影）。
 *
 * <p>{@code merchantId} 已是 {@code m_} 前缀业务号（design D4：前缀在边界解析/格式化）。</p>
 */
public record MerchantSubmitResult(String merchantId, String auditStatus) {
}