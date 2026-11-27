package com.msz.prod.pojo.entity;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * {@code item} 行载体（er.md §6.1 数据字典 / §7.1 表设计说明书，不分片）。
 *
 * <p>字段与列一一对应（camelCase ↔ snake_case，由 MyBatis 驼峰映射完成）；
 * {@code status} 的五值 {@code DRAFT/REVIEWING/LISTED/DELISTED/FORCE_DELISTED} 以字符串承载——
 * 枚举本体归 {@code domain/ItemStatus}（组 7），此处不重复定义以免 G-13 简单类名冲突。</p>
 *
 * <p>{@code imageKeys} / {@code reportKeys} 是 JSON 列，实体按 JSON 文本承载（仅存 OSS 对象键）。
 * 本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class ItemEntity {

    /** 雪花 ID（infra-idgen）；API 输出 {@code item_} 前缀字符串。 */
    private long itemId;

    /** 供应商编号（引用 {@code supplier_binding.supplier_id}）。 */
    private String supplierId;

    /** 品类（首期农资/食材，R-09）。 */
    private String category;

    /** 关联批次号（存量值，C-09 裁剪后不再跨服务校验）。 */
    private String batchId;

    /** 商品名称。 */
    private String name;

    /** 规格（可选，空值即 NULL）。 */
    private String spec;

    /** 价格（元），decimal(18,2)，供应商自主定价（R-08）。 */
    private BigDecimal price;

    /** 计价单位。 */
    private String unit;

    /** 商品图片 OSS 对象键（JSON 文本）。 */
    private String imageKeys;

    /** 检测报告 OSS 对象键（JSON 文本）；过期 → 3003 拒绝上架。 */
    private String reportKeys;

    /** 状态机字面量：DRAFT / REVIEWING / LISTED / DELISTED / FORCE_DELISTED。 */
    private String status;

    /** 审核时间（REVIEWING → LISTED 时回填）。 */
    private Instant reviewedAt;

    /** 审核人（脱敏展示）。 */
    private String reviewedBy;

    /** 下架时间（主动/强制下架留痕）。 */
    private Instant delistedAt;

    /** 下架原因（审核驳回时复用本列记录驳回理由，D1）。 */
    private String delistReason;

    /** 创建时间（上架受理）。 */
    private Instant createdAt;

    /** 最近更新时间（状态机迁移）。 */
    private Instant updatedAt;

    public long getItemId() {
        return itemId;
    }

    public void setItemId(long itemId) {
        this.itemId = itemId;
    }

    public String getSupplierId() {
        return supplierId;
    }

    public void setSupplierId(String supplierId) {
        this.supplierId = supplierId;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public String getBatchId() {
        return batchId;
    }

    public void setBatchId(String batchId) {
        this.batchId = batchId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getSpec() {
        return spec;
    }

    public void setSpec(String spec) {
        this.spec = spec;
    }

    public BigDecimal getPrice() {
        return price;
    }

    public void setPrice(BigDecimal price) {
        this.price = price;
    }

    public String getUnit() {
        return unit;
    }

    public void setUnit(String unit) {
        this.unit = unit;
    }

    public String getImageKeys() {
        return imageKeys;
    }

    public void setImageKeys(String imageKeys) {
        this.imageKeys = imageKeys;
    }

    public String getReportKeys() {
        return reportKeys;
    }

    public void setReportKeys(String reportKeys) {
        this.reportKeys = reportKeys;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Instant getReviewedAt() {
        return reviewedAt;
    }

    public void setReviewedAt(Instant reviewedAt) {
        this.reviewedAt = reviewedAt;
    }

    public String getReviewedBy() {
        return reviewedBy;
    }

    public void setReviewedBy(String reviewedBy) {
        this.reviewedBy = reviewedBy;
    }

    public Instant getDelistedAt() {
        return delistedAt;
    }

    public void setDelistedAt(Instant delistedAt) {
        this.delistedAt = delistedAt;
    }

    public String getDelistReason() {
        return delistReason;
    }

    public void setDelistReason(String delistReason) {
        this.delistReason = delistReason;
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