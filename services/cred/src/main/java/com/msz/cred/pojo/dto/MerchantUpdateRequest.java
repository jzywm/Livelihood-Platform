package com.msz.cred.pojo.dto;

/**
 * 商户档案维护入参（CRED-05，契约 {@code MerchantUpdateRequest}，openapi.yaml:800-817）。
 *
 * <p>契约说明「至少提交一个更新项」：四项全空 → 应用层抛 1001。{@code contact} 是 L2 密文列，
 * 由 {@code EncryptedStringTypeHandler} 加密落库；响应只回脱敏形态。</p>
 */
public record MerchantUpdateRequest(
        String licenseImageKey,
        String permitImageKey,
        String scope,
        String contact) {
}