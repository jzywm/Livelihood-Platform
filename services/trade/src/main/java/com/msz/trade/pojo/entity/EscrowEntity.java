package com.msz.trade.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code escrow_YYYYMM} 行载体（er.md §6.2 数据字典 / §7.2 表设计说明书，<b>随订单同分片</b>）。
 *
 * <p><b>表名</b>：裸表名 {@code escrow}（{@link TableName}）——按 {@code created_at} 的 UTC 月份
 * 路由到 {@code escrow_YYYYMM}，与订单落同一个月表（{@code buyer_id} 冗余自订单）。
 * {@code @TableName} 只声明逻辑裸表名，SQL 手写在 {@code repository/EscrowMapper}，
 * 不用 MyBatis-Plus 的 CRUD / 逻辑删除 / 自动填充（父 agent Ruling 7）。</p>
 *
 * <p><b>金额</b>：{@code amount} 为 {@link BigDecimal}，对齐 {@code decimal(18,2)}（design D13）；时间为
 * {@link LocalDateTime}，语义 UTC 墙钟。</p>
 */
@TableName("escrow")
public class EscrowEntity {

    /** 托管单号（雪花）；API 输出 {@code esc_} 前缀。 */
    private long escrowId;

    /** 1:1 关联订单（{@code uk_order}）。 */
    private long orderId;

    /** 分片键（冗余自订单，随订单同分片）。 */
    private long buyerId;

    /** 托管状态机：FROZEN / RELEASED / REFUNDED。 */
    private String status;

    /** 托管金额（元，= order.total_amount）：decimal(18,2) ↔ BigDecimal。 */
    private BigDecimal amount;

    /** 通道交易号（证据链）；NULL 豁免唯一索引。 */
    private String channelOrderNo;

    /** 存证哈希 SHA-256 链（P-02，接口不暴露）。 */
    private String hash;

    /** 托管时间（UTC 墙钟），分片键之一 + 分表路由依据。 */
    private LocalDateTime createdAt;

    public long getEscrowId() {
        return escrowId;
    }

    public void setEscrowId(long escrowId) {
        this.escrowId = escrowId;
    }

    public long getOrderId() {
        return orderId;
    }

    public void setOrderId(long orderId) {
        this.orderId = orderId;
    }

    public long getBuyerId() {
        return buyerId;
    }

    public void setBuyerId(long buyerId) {
        this.buyerId = buyerId;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public void setAmount(BigDecimal amount) {
        this.amount = amount;
    }

    public String getChannelOrderNo() {
        return channelOrderNo;
    }

    public void setChannelOrderNo(String channelOrderNo) {
        this.channelOrderNo = channelOrderNo;
    }

    public String getHash() {
        return hash;
    }

    public void setHash(String hash) {
        this.hash = hash;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}