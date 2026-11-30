package com.msz.trade.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * {@code trade_review} 行载体（er.md §6.6 数据字典 / §7.6 表设计说明书，<b>暂不分片</b>）。
 *
 * <p>每单每方至多一条（{@code UK uk_order_reviewer(order_id, reviewer_id)}），重复互评由状态机 +
 * 该唯一键拦截 3007；{@code evidence_keys} 只存 OSS 对象键（JSON 列以字符串承载，同 prod 口径）。</p>
 *
 * <p><b>{@code itemId} 是父 agent 裁决的 schema 增补</b>：7.2 内部读
 * {@code GET /trade/internal/items/{itemId}/reviews} 必须按商品聚合，而 er.md §6.6 无该列；
 * 跨月 order 表 JOIN 被 §5.3 禁止，故按下单时的 {@code order.item_id} 冗余一份（配
 * {@code idx_item_created(item_id, created_at)}）。本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("trade_review")
public class TradeReviewEntity {

    /** 互评号（雪花）；API 输出 {@code trev_} 前缀。 */
    private long reviewId;

    /** 关联订单。 */
    private long orderId;

    /** 商品编号（冗余自订单，按商品聚合评价；只读引用 PROD）。 */
    private String itemId;

    /** 评价方账号。 */
    private long reviewerId;

    /** 被评价方账号。 */
    private long revieweeId;

    /** 评分 1~5 星（tinyint UNSIGNED）。 */
    private int rating;

    /** 评价内容（≤1000）。 */
    private String comment;

    /** 证据附件 OSS 对象键（JSON 字符串，可空）。 */
    private String evidenceKeys;

    /** 评价时间（UTC 墙钟）。 */
    private LocalDateTime createdAt;

    public long getReviewId() {
        return reviewId;
    }

    public void setReviewId(long reviewId) {
        this.reviewId = reviewId;
    }

    public long getOrderId() {
        return orderId;
    }

    public void setOrderId(long orderId) {
        this.orderId = orderId;
    }

    public String getItemId() {
        return itemId;
    }

    public void setItemId(String itemId) {
        this.itemId = itemId;
    }

    public long getReviewerId() {
        return reviewerId;
    }

    public void setReviewerId(long reviewerId) {
        this.reviewerId = reviewerId;
    }

    public long getRevieweeId() {
        return revieweeId;
    }

    public void setRevieweeId(long revieweeId) {
        this.revieweeId = revieweeId;
    }

    public int getRating() {
        return rating;
    }

    public void setRating(int rating) {
        this.rating = rating;
    }

    public String getComment() {
        return comment;
    }

    public void setComment(String comment) {
        this.comment = comment;
    }

    public String getEvidenceKeys() {
        return evidenceKeys;
    }

    public void setEvidenceKeys(String evidenceKeys) {
        this.evidenceKeys = evidenceKeys;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}