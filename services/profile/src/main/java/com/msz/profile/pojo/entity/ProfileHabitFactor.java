package com.msz.profile.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code profile_habit_factor} 行载体（{@code er.md} §6.7 / §7.7，<b>不分片</b>）：14 列逐条对齐，字段名 =
 * 列名 camelCase。
 *
 * <p><b>业务号来自 AICORE</b>：{@code factor_id} 是 {@code fac_} + UUID 的 varchar(32)，由 AICORE 计算
 * 产出，PROFILE <b>原样落库、不重新发号</b>（design D4）。</p>
 *
 * <p><b>覆盖写</b>：{@code uk_account_factor(account_id, factor_code)} 承重算覆盖——同一账户重算后行数
 * 不变，{@code factor_id} 换成 AICORE 本次下发值（不保留多版本历史，design D4）。</p>
 *
 * <p><b>只存权重/计数/证据</b>：不存「价格敏感型」一类人格推断标签（spec「记录不含人格标签」）；
 * 十类因素码以画像契约为唯一码表（design D5）。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class ProfileHabitFactor {

    /** {@code factor_id}：varchar(32) 业务号 {@code fac_} + UUID，由 AICORE 发号。 */
    private String factorId;
    /** {@code account_id}：所属账户，<b>唯一键成员</b>。 */
    private long accountId;
    /** {@code factor_code}：十类因素码之一（{@code HabitFactorCode}），<b>唯一键成员</b>。 */
    private String factorCode;
    /** {@code weight}：该因素在该用户决策中的影响权重 0~1，明文存、需参与 SQL 排序。 */
    private BigDecimal weight;
    /** {@code sample_count}：参与统计的决策次数。 */
    private int sampleCount;
    /** {@code confidence}：置信度 0~1（样本不足示弱）。 */
    private BigDecimal confidence;
    /** {@code evidence}：典型对比证据 JSON（≤3 条 {@code {summary}}）。 */
    private String evidence;
    /** {@code factors_json}：扩展因素快照 JSON（口径固定前可空；3.x 不写）。 */
    private String factorsJson;
    /** {@code status}：生命周期 {@code ACTIVE / DISABLED / DELETED}。 */
    private String status;
    /** {@code last_evidence_at}：最近一次证据时间（随重算刷新）。 */
    private LocalDateTime lastEvidenceAt;
    /** {@code deleted_at}：软删时间（随画像删除；3.x 不写）。 */
    private LocalDateTime deletedAt;
    /** {@code cleanup_deadline}：衍生数据清理期限（= 画像删除日 + 30 天；3.x 不写）。 */
    private LocalDateTime cleanupDeadline;
    /** {@code updated_at}：最近重算时间。 */
    private LocalDateTime updatedAt;

    public String getFactorId() {
        return factorId;
    }

    public void setFactorId(String factorId) {
        this.factorId = factorId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getFactorCode() {
        return factorCode;
    }

    public void setFactorCode(String factorCode) {
        this.factorCode = factorCode;
    }

    public BigDecimal getWeight() {
        return weight;
    }

    public void setWeight(BigDecimal weight) {
        this.weight = weight;
    }

    public int getSampleCount() {
        return sampleCount;
    }

    public void setSampleCount(int sampleCount) {
        this.sampleCount = sampleCount;
    }

    public BigDecimal getConfidence() {
        return confidence;
    }

    public void setConfidence(BigDecimal confidence) {
        this.confidence = confidence;
    }

    public String getEvidence() {
        return evidence;
    }

    public void setEvidence(String evidence) {
        this.evidence = evidence;
    }

    public String getFactorsJson() {
        return factorsJson;
    }

    public void setFactorsJson(String factorsJson) {
        this.factorsJson = factorsJson;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public LocalDateTime getLastEvidenceAt() {
        return lastEvidenceAt;
    }

    public void setLastEvidenceAt(LocalDateTime lastEvidenceAt) {
        this.lastEvidenceAt = lastEvidenceAt;
    }

    public LocalDateTime getDeletedAt() {
        return deletedAt;
    }

    public void setDeletedAt(LocalDateTime deletedAt) {
        this.deletedAt = deletedAt;
    }

    public LocalDateTime getCleanupDeadline() {
        return cleanupDeadline;
    }

    public void setCleanupDeadline(LocalDateTime cleanupDeadline) {
        this.cleanupDeadline = cleanupDeadline;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}