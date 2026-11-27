package com.msz.prod.pojo.entity;

import java.time.Instant;

/**
 * {@code inquiry} 行载体（er.md §6.3 数据字典 / §7.3 表设计说明书，不分片）。
 *
 * <p>{@code status} 两值 {@code PENDING}/{@code RESPONDED} 以字符串承载（与 {@code InquiryStatus} 逐字一致）；
 * D2=A2 只做「已回应」状态位，本变更无「改为 RESPONDED」的写入口，故 {@code status} 恒 {@code PENDING}、
 * {@code respondedAt} 恒空（design D14）。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class InquiryEntity {

    /** 询价单号（业务号 {@code inq_} 前缀）。 */
    private String inquiryId;

    /** 询价采购方（ACC 账户号），越权校验 2002。 */
    private long accountId;

    /** 询价供应商（可选，引用 {@code supplier_binding.supplier_id}）。 */
    private String supplierId;

    /** 询价商品（可选，存 {@code item_} 前缀字符串）。 */
    private String itemId;

    /** 询价内容（必填，≤1000，只撮合不代定价）。 */
    private String content;

    /** 用量（可选）。 */
    private String quantity;

    /** 预算（可选）。 */
    private String budget;

    /** 回应状态位：PENDING / RESPONDED，默认 PENDING。 */
    private String status;

    /** 应答时间（status=RESPONDED 时回填，PENDING 为 NULL）。 */
    private Instant respondedAt;

    /** 询价时间。 */
    private Instant createdAt;

    public String getInquiryId() {
        return inquiryId;
    }

    public void setInquiryId(String inquiryId) {
        this.inquiryId = inquiryId;
    }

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

    public String getItemId() {
        return itemId;
    }

    public void setItemId(String itemId) {
        this.itemId = itemId;
    }

    public String getContent() {
        return content;
    }

    public void setContent(String content) {
        this.content = content;
    }

    public String getQuantity() {
        return quantity;
    }

    public void setQuantity(String quantity) {
        this.quantity = quantity;
    }

    public String getBudget() {
        return budget;
    }

    public void setBudget(String budget) {
        this.budget = budget;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Instant getRespondedAt() {
        return respondedAt;
    }

    public void setRespondedAt(Instant respondedAt) {
        this.respondedAt = respondedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}