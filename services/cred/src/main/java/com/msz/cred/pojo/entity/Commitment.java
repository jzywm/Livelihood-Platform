package com.msz.cred.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code commitment} 行载体（`er.md` §6.4，不分片，与 merchant 1:1）：6 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>状态机</b>：{@code status} 用 {@link String} 承载 {@code CommitmentStatus} 字面量
 * {@code COMMITTED ⇄ REVOKED}；撤销时 {@code reason} 必填并留痕（`er.md` §7.4）。</p>
 *
 * <p><b>无密文列</b>：`er.md` §6.4 未标注「密文」，故无 {@link Encrypted} 标注。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class Commitment {

    /** {@code merchant_id}：主键，与 merchant 1:1（复用商户主键）。 */
    private long merchantId;
    /** {@code commit_type}：承诺类型（M1 固定「未成年人禁入」）。 */
    private String commitType;
    /** {@code status}：{@code CommitmentStatus} 字面量 {@code COMMITTED/REVOKED}。 */
    private String status;
    /** {@code reason}：撤销原因（撤销时必填，留痕）。 */
    private String reason;
    /** {@code committed_at}：首次标注时间。 */
    private LocalDateTime committedAt;
    /** {@code updated_at}：更新时间（留痕）。 */
    private LocalDateTime updatedAt;

    public long getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(long merchantId) {
        this.merchantId = merchantId;
    }

    public String getCommitType() {
        return commitType;
    }

    public void setCommitType(String commitType) {
        this.commitType = commitType;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public LocalDateTime getCommittedAt() {
        return committedAt;
    }

    public void setCommittedAt(LocalDateTime committedAt) {
        this.committedAt = committedAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}