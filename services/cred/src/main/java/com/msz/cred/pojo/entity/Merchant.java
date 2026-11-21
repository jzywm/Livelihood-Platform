package com.msz.cred.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code merchant} 行载体（`er.md` §6.1，共享主库不分片）：14 列与 §6.1 数据字典逐条对齐，
 * 字段名 = 列名 camelCase（`mapUnderscoreToCamelCase` 已开，见 design D2）。
 *
 * <p><b>密文列（R-03）</b>：{@code name}/{@code legal_person} 为 L1、{@code license_no}/{@code contact}
 * 为 L2，落库前经 AES-256-GCM 加密（{@link Encrypted} 标注；`er.md` §7.1「安全」条目把 {@code name}
 * 一并列为 L1 密文）。{@code license_no_hash} 是 HMAC-SHA256 指纹辅助列，只用于入驻幂等比对，
 * **任何响应都不得露出**。</p>
 *
 * <p><b>枚举列</b>：{@code audit_status} 用 {@code String} 承载 {@code AuditStatus} 字面量
 * （枚举本体在 domain/model，实体不依赖 domain）。</p>
 *
 * <p><b>时间</b>：{@code datetime(3)} 统一 {@link LocalDateTime}（UTC 语义、毫秒精度，
 * 输出时区转换在 vo/application）。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径），转换逻辑在 vo / application。</p>
 */
public class Merchant {

    /** {@code merchant_id}：bigint UNSIGNED 主键，雪花 ID（API 输出 {@code m_} 前缀）。 */
    private long merchantId;
    /** {@code account_id}：关联 ACC 账户，只读引用；一账户一商户。 */
    private long accountId;
    /** {@code name}：商户名称；L1 密文 + 脱敏展示（如 张*饭馆）。 */
    @Encrypted(level = "L1")
    private String name;
    /** {@code category}：主营类目（监管视图 {@code industry} 同义复用本列）。 */
    private String category;
    /** {@code license_no}：营业执照统一社会信用代码；L2 密文，输出脱敏。 */
    @Encrypted(level = "L2")
    private String licenseNo;
    /** {@code license_no_hash}：HMAC-SHA256 指纹（入驻幂等键），接口不暴露。 */
    private String licenseNoHash;
    /** {@code legal_person}：法定代表人姓名；L1 密文，实名回传，输出脱敏（张*）。 */
    @Encrypted(level = "L1")
    private String legalPerson;
    /** {@code scope}：经营范围。 */
    private String scope;
    /** {@code contact}：联系方式；L2 密文，输出脱敏。 */
    @Encrypted(level = "L2")
    private String contact;
    /** {@code audit_status}：{@code AuditStatus} 字面量 {@code PENDING/APPROVED/REJECTED}。 */
    private String auditStatus;
    /** {@code age_gate_restricted}：未成年人禁购标记（tinyint(1)，默认 false）。 */
    private boolean ageGateRestricted;
    /** {@code age_gate_updated_at}：禁购标记更新时间。 */
    private LocalDateTime ageGateUpdatedAt;
    /** {@code created_at}：建档时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：更新时间（留痕）。 */
    private LocalDateTime updatedAt;

    public long getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(long merchantId) {
        this.merchantId = merchantId;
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

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public String getLicenseNo() {
        return licenseNo;
    }

    public void setLicenseNo(String licenseNo) {
        this.licenseNo = licenseNo;
    }

    public String getLicenseNoHash() {
        return licenseNoHash;
    }

    public void setLicenseNoHash(String licenseNoHash) {
        this.licenseNoHash = licenseNoHash;
    }

    public String getLegalPerson() {
        return legalPerson;
    }

    public void setLegalPerson(String legalPerson) {
        this.legalPerson = legalPerson;
    }

    public String getScope() {
        return scope;
    }

    public void setScope(String scope) {
        this.scope = scope;
    }

    public String getContact() {
        return contact;
    }

    public void setContact(String contact) {
        this.contact = contact;
    }

    public String getAuditStatus() {
        return auditStatus;
    }

    public void setAuditStatus(String auditStatus) {
        this.auditStatus = auditStatus;
    }

    public boolean isAgeGateRestricted() {
        return ageGateRestricted;
    }

    public void setAgeGateRestricted(boolean ageGateRestricted) {
        this.ageGateRestricted = ageGateRestricted;
    }

    public LocalDateTime getAgeGateUpdatedAt() {
        return ageGateUpdatedAt;
    }

    public void setAgeGateUpdatedAt(LocalDateTime ageGateUpdatedAt) {
        this.ageGateUpdatedAt = ageGateUpdatedAt;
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