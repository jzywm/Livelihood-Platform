package com.msz.cred.pojo.vo;

/**
 * 技能证视图（openapi {@code PersonDetail.skillCerts[]}）：证书名称 + 核验状态。
 */
public record SkillCertView(String name, String status) {
}