package com.msz.cred.pojo.bo;

import java.time.LocalDate;

/**
 * 营业执照公示信息（{@code merchant_archive.license_json} 的解析结果）。
 *
 * <p>{@code licenseNo} 是<b>已脱敏</b>形态（写入快照时即脱敏，读取不再二次处理）；
 * {@code validTo} 可空（入驻时无有效期来源，OCR 真实返回后回填）。</p>
 */
public record MerchantLicenseInfo(String licenseNo, LocalDate validTo) {
}