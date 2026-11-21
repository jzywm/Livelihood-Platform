package com.msz.cred.pojo.dto;

/**
 * 商户入驻入参（CRED-01，契约 {@code MerchantOnboardRequest}，openapi.yaml:603-632）。
 *
 * <p><b>字段即契约</b>：{@code licenseNo}/{@code licenseImageKey}/{@code legalPerson}/{@code scope}/
 * {@code category} 为契约 {@code required}，必填校验在应用层（缺失 → 1001）；{@code permitImageKey}
 * 可选。</p>
 *
 * <p><b>R-02 口径</b>：请求<b>不含</b>法人身份证号与证件照片，法人实名信息经实名回传获取；本 DTO 不补
 * 契约外字段（{@code name} 亦不在契约内，商户名称由 OCR/实名回传回填，见
 * {@code MerchantOnboardService}）。</p>
 */
public record MerchantOnboardRequest(
        String licenseNo,
        String licenseImageKey,
        String permitImageKey,
        String legalPerson,
        String scope,
        String category) {
}