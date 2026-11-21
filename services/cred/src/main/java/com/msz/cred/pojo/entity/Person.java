package com.msz.cred.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code person} 行载体（`er.md` §6.5，不分片一人一档）：8 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>密文列（R-03）</b>：{@code name}/{@code id_no} 为 L1，落库前经 AES-256-GCM 加密
 * （{@link Encrypted} 标注）；身份证号经实名回传回填，平台不收集证件照片（R-02）。</p>
 *
 * <p><b>不落库的字段</b>：雇佣履历 {@code employmentHistory} 权威在 EMP，本实体与表都没有该列
 * （`er.md` §6.5 表后说明）；健康证/技能证落 {@code certificate}。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class Person {

    /** {@code person_id}：bigint UNSIGNED 主键，雪花 ID（API 输出 {@code p_} 前缀）。 */
    private long personId;
    /** {@code account_id}：关联 ACC 账户，只读引用；一账户一人员。 */
    private long accountId;
    /** {@code name}：姓名；L1 密文，实名回传，输出脱敏（李*华）。 */
    @Encrypted(level = "L1")
    private String name;
    /** {@code id_no}：身份证号；L1 密文，实名回传（R-02）。 */
    @Encrypted(level = "L1")
    private String idNo;
    /** {@code occupation}：职业（如 厨师）。 */
    private String occupation;
    /** {@code audit_status}：{@code AuditStatus} 字面量 {@code PENDING/APPROVED/REJECTED}。 */
    private String auditStatus;
    /** {@code created_at}：建档时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：更新时间。 */
    private LocalDateTime updatedAt;

    public long getPersonId() {
        return personId;
    }

    public void setPersonId(long personId) {
        this.personId = personId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getIdNo() {
        return idNo;
    }

    public void setIdNo(String idNo) {
        this.idNo = idNo;
    }

    public String getOccupation() {
        return occupation;
    }

    public void setOccupation(String occupation) {
        this.occupation = occupation;
    }

    public String getAuditStatus() {
        return auditStatus;
    }

    public void setAuditStatus(String auditStatus) {
        this.auditStatus = auditStatus;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}