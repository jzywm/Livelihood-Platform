package com.msz.cred.pojo.entity;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * {@code certificate} 行载体（`er.md` §6.6，不分片）：11 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>JSON 列</b>：{@code ocr_result} 以 {@link String} 承载 AICORE OCR 预审结果 JSON 文本
 * （design「JSON 列在 MyBatis 中按字符串往返」），解析失败按 5001 处理。</p>
 *
 * <p><b>媒体原文不入库</b>：{@code file_url} 只存 OSS 对象键（`er.md` §6.6、§7.6「安全」）；
 * 本表无 L1/L2 密文列——建库健康证等敏感件由「仅存对象键 + OCR 结果只留脱敏识别值」承载，
 * 故无 {@link Encrypted} 标注。</p>
 *
 * <p><b>有效期</b>：{@code valid_to} 是 {@code date}（无时间部分），临期扫描以它为唯一依据。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class Certificate {

    /** {@code certificate_id}：bigint UNSIGNED 主键，雪花 ID。 */
    private long certificateId;
    /** {@code subject_type}：{@code SubjectType} 字面量 {@code MERCHANT/PERSON}。 */
    private String subjectType;
    /** {@code subject_id}：关联 merchant_id / person_id。 */
    private long subjectId;
    /** {@code cert_type}：{@code CertType} 字面量 {@code LICENSE/PERMIT/HEALTH_CERT/SKILL_CERT}。 */
    private String certType;
    /** {@code cert_name}：证书名称（如 中式烹调师（中级））。 */
    private String certName;
    /** {@code file_url}：证照图像 OSS 对象键（不存媒体原文）。 */
    private String fileUrl;
    /** {@code ocr_result}：AICORE OCR 预审结果，JSON 文本。 */
    private String ocrResult;
    /** {@code audit_status}：{@code AuditStatus} 字面量 {@code PENDING/APPROVED/REJECTED/EXPIRED}。 */
    private String auditStatus;
    /** {@code cert_status}：{@code CertStatus} 字面量 {@code VALID/EXPIRING/EXPIRED/UNDER_REVIEW}。 */
    private String certStatus;
    /** {@code valid_to}：有效期至（临期扫描依据，date）。 */
    private LocalDate validTo;
    /** {@code created_at}：上传时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：更新时间。 */
    private LocalDateTime updatedAt;

    public long getCertificateId() {
        return certificateId;
    }

    public void setCertificateId(long certificateId) {
        this.certificateId = certificateId;
    }

    public String getSubjectType() {
        return subjectType;
    }

    public void setSubjectType(String subjectType) {
        this.subjectType = subjectType;
    }

    public long getSubjectId() {
        return subjectId;
    }

    public void setSubjectId(long subjectId) {
        this.subjectId = subjectId;
    }

    public String getCertType() {
        return certType;
    }

    public void setCertType(String certType) {
        this.certType = certType;
    }

    public String getCertName() {
        return certName;
    }

    public void setCertName(String certName) {
        this.certName = certName;
    }

    public String getFileUrl() {
        return fileUrl;
    }

    public void setFileUrl(String fileUrl) {
        this.fileUrl = fileUrl;
    }

    public String getOcrResult() {
        return ocrResult;
    }

    public void setOcrResult(String ocrResult) {
        this.ocrResult = ocrResult;
    }

    public String getAuditStatus() {
        return auditStatus;
    }

    public void setAuditStatus(String auditStatus) {
        this.auditStatus = auditStatus;
    }

    public String getCertStatus() {
        return certStatus;
    }

    public void setCertStatus(String certStatus) {
        this.certStatus = certStatus;
    }

    public LocalDate getValidTo() {
        return validTo;
    }

    public void setValidTo(LocalDate validTo) {
        this.validTo = validTo;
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