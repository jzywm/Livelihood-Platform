package com.msz.cred.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code merchant_archive} 行载体（`er.md` §6.2，不分片，与 merchant 1:1）：12 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>JSON 列</b>：{@code license_json}/{@code punishments}/{@code inspections}/{@code anomaly_tags}
 * 一律以 {@link String} 承载 JSON 文本（design「JSON 列在 MyBatis 中按字符串往返」），
 * 解析为 record 在应用层完成，解析失败按 5001 处理。</p>
 *
 * <p><b>无密文列</b>：本表是脱敏公示快照，`er.md` §6.2 未标注任何「密文」列；
 * {@code credit_score} 只是读模型冗余，权威在 {@code credit_score} 表。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class MerchantArchive {

    /** {@code merchant_id}：主键，与 merchant 1:1（复用商户主键）。 */
    private long merchantId;
    /** {@code name}：商户名称（脱敏展示）。 */
    private String name;
    /** {@code category}：主营类目。 */
    private String category;
    /** {@code license_json}：营业执照公示信息 {@code {licenseNo(脱敏), validTo}}，JSON 文本。 */
    private String licenseJson;
    /** {@code punishments}：处罚记录数组（脱敏公示），JSON 文本。 */
    private String punishments;
    /** {@code inspections}：抽检结果数组（脱敏公示），JSON 文本。 */
    private String inspections;
    /** {@code complaint_rate}：投诉率 0~1（decimal(3,2)）。 */
    private BigDecimal complaintRate;
    /** {@code review_rate}：好评率 0~1（decimal(3,2)）。 */
    private BigDecimal reviewRate;
    /** {@code credit_score}：信用分公示快照（decimal(5,2)），权威在 credit_score 表。 */
    private BigDecimal creditScore;
    /** {@code anomaly_tags}：异常标记数组（证照临期/年检/投诉激增），JSON 文本。 */
    private String anomalyTags;
    /** {@code price_version}：当前公示价目表版本号（int UNSIGNED）。 */
    private Integer priceVersion;
    /** {@code updated_at}：快照更新时间。 */
    private LocalDateTime updatedAt;

    public long getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(long merchantId) {
        this.merchantId = merchantId;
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

    public String getLicenseJson() {
        return licenseJson;
    }

    public void setLicenseJson(String licenseJson) {
        this.licenseJson = licenseJson;
    }

    public String getPunishments() {
        return punishments;
    }

    public void setPunishments(String punishments) {
        this.punishments = punishments;
    }

    public String getInspections() {
        return inspections;
    }

    public void setInspections(String inspections) {
        this.inspections = inspections;
    }

    public BigDecimal getComplaintRate() {
        return complaintRate;
    }

    public void setComplaintRate(BigDecimal complaintRate) {
        this.complaintRate = complaintRate;
    }

    public BigDecimal getReviewRate() {
        return reviewRate;
    }

    public void setReviewRate(BigDecimal reviewRate) {
        this.reviewRate = reviewRate;
    }

    public BigDecimal getCreditScore() {
        return creditScore;
    }

    public void setCreditScore(BigDecimal creditScore) {
        this.creditScore = creditScore;
    }

    public String getAnomalyTags() {
        return anomalyTags;
    }

    public void setAnomalyTags(String anomalyTags) {
        this.anomalyTags = anomalyTags;
    }

    public Integer getPriceVersion() {
        return priceVersion;
    }

    public void setPriceVersion(Integer priceVersion) {
        this.priceVersion = priceVersion;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}