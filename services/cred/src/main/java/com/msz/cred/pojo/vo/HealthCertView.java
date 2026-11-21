package com.msz.cred.pojo.vo;

import java.time.LocalDate;

/**
 * 健康证视图（openapi {@code PersonDetail.healthCert}）：核验状态 + 有效期至。
 *
 * <p>只做契约投影：{@code status} 已是 {@code audit_status} 字面量，{@code validTo} 为 {@code date}。</p>
 */
public record HealthCertView(String status, LocalDate validTo) {
}