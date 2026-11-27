package com.msz.prod.pojo.entity;

import java.time.Instant;

/**
 * {@code supplier_binding} 行载体（er.md §6.7 数据字典 / §7.7 表设计说明书，不分片）。
 *
 * <p><b>账户 → 供应商多对一</b>：{@code accountId} 直接作主键（取自 ACC 账户号，本服务不发号），
 * 一个账户只对应一个供应商；{@code supplierId} 是普通索引 {@code idx_supplier_id}（不唯一），
 * 同一供应商可由多个账户管理。{@code status} 两值 {@code ACTIVE}/{@code DISABLED} 以字符串承载，
 * {@code DISABLED} 视为未绑定（越权按 2002），解绑置状态、不删行。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class SupplierBindingEntity {

    /** ACC 账户号（与 favorite/inquiry.account_id 同类型同语义），主键。 */
    private long accountId;

    /** 供应商编号（{@code s_} 前缀，多对一）。 */
    private String supplierId;

    /** 绑定状态：ACTIVE / DISABLED，默认 ACTIVE。 */
    private String status;

    /** 绑定登记时间。 */
    private Instant createdAt;

    /** 最近更新时间（状态变更留痕）。 */
    private Instant updatedAt;

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getSupplierId() {
        return supplierId;
    }

    public void setSupplierId(String supplierId) {
        this.supplierId = supplierId;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}