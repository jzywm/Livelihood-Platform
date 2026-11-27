package com.msz.prod.pojo.entity;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * {@code seckill_activity} 行载体（er.md §6.5 数据字典 / §7.5 表设计说明书，不分片）。
 *
 * <p><b>不含库存列</b>：活动库存由 {@code seckill_sku} 独立记账（D22 两套账），
 * {@code totalStock}/{@code remainingStock}/{@code soldRatio} 一律由 {@code seckill_sku} 求和派生。
 * {@code status} 三值 {@code UPCOMING}/{@code ONGOING}/{@code ENDED} 以字符串承载（与
 * {@code SeckillActivityStatus} 逐字一致），业务判定由 {@code startAt}/{@code endAt} 派生，本列只做筛选与留痕。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class SeckillActivityEntity {

    /** 活动编号（业务号 {@code act_} 前缀，API 字段 {@code actId}）。 */
    private String activityId;

    /** 关联商品（{@code item_} 前缀字符串，逻辑关联非 FK）。 */
    private String itemId;

    /** 秒杀价（元），供应商自主定价（R-08）。 */
    private BigDecimal seckillPrice;

    /** 每人每活动限购件数（账号维度，≥1）。 */
    private int purchaseLimit;

    /** 活动状态：UPCOMING / ONGOING / ENDED。 */
    private String status;

    /** 开抢时间。 */
    private Instant startAt;

    /** 活动结束时间。 */
    private Instant endAt;

    /** 创建时间。 */
    private Instant createdAt;

    /** 最近更新时间（状态/价格/限购变更留痕）。 */
    private Instant updatedAt;

    public String getActivityId() {
        return activityId;
    }

    public void setActivityId(String activityId) {
        this.activityId = activityId;
    }

    public String getItemId() {
        return itemId;
    }

    public void setItemId(String itemId) {
        this.itemId = itemId;
    }

    public BigDecimal getSeckillPrice() {
        return seckillPrice;
    }

    public void setSeckillPrice(BigDecimal seckillPrice) {
        this.seckillPrice = seckillPrice;
    }

    public int getPurchaseLimit() {
        return purchaseLimit;
    }

    public void setPurchaseLimit(int purchaseLimit) {
        this.purchaseLimit = purchaseLimit;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Instant getStartAt() {
        return startAt;
    }

    public void setStartAt(Instant startAt) {
        this.startAt = startAt;
    }

    public Instant getEndAt() {
        return endAt;
    }

    public void setEndAt(Instant endAt) {
        this.endAt = endAt;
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