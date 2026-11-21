package com.msz.cred.pojo.vo;

import java.time.LocalDate;

/**
 * 营业执照公示视图（契约 {@code MerchantArchive.license}，openapi.yaml:743-755）。
 *
 * <p>{@code licenseNo} 必须是<b>脱敏形态</b>（如 {@code 91130100**********}，R-03）；
 * 明文证件号与 {@code license_no_hash} 指纹列一律不出现在任何响应里（design D5）。</p>
 */
public record MerchantLicenseView(String licenseNo, LocalDate validTo) {
}