package com.msz.cred.pojo.bo;

/**
 * 技能证聚合结果（openapi {@code PersonDetail.skillCerts[]}）：证书名称 + 核验状态。
 *
 * <p>{@code status} 取 {@code certificate.audit_status} 字面量（PENDING/APPROVED/REJECTED）；
 * 无技能证时聚合为<b>空列表</b>，不返回 {@code null}。</p>
 */
public record PersonSkillCertResult(String name, String status) {
}