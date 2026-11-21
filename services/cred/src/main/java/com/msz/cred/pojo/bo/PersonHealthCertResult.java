package com.msz.cred.pojo.bo;

import java.time.LocalDate;

/**
 * 健康证聚合结果（openapi {@code PersonDetail.healthCert}）：核验状态 + 有效期至。
 *
 * <p>{@code status} 取 {@code certificate.audit_status} 字面量（PENDING/APPROVED/REJECTED/EXPIRED，
 * 后者为健康证到期自动态）；无健康证时聚合结果为 {@code null}（契约该字段非必填）。</p>
 */
public record PersonHealthCertResult(String status, LocalDate validTo) {
}