package com.msz.trade.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * {@code order_event} 行载体（design D2 —— er.md 漏项，本变更补表，<b>不分片</b>）。
 *
 * <p>列清单由本变更 G4 组定稿（父 agent Ruling 5，其后裁决 {@code actor_role} 取 ACC 六方角色），
 * 9.1 组按 {@code V1__trade_schema.sql} 的 {@code order_event} 段回写 er.md §6/§7。时间轴按
 * {@code occurred_at} 升序、{@code idx_order_time(order_id, occurred_at)} 覆盖该扫描；「事件后状态」
 * 不落列，由 {@code eventType} 确定性派生（查询面组装，见 V1 注释）。</p>
 *
 * <p><b>{@code actorId} 用包装类型 {@link Long}</b>：系统动作没有操作者账号（列 NULL）。
 * 本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("order_event")
public class OrderEventEntity {

    /** 事件 ID（雪花，接口不输出）。 */
    private long eventId;

    /** 关联订单。 */
    private long orderId;

    /** 事件类型：CREATED / PAID / CANCELLED / SHIPPED / ACCEPTED / REJECTED / COMPLETED / REVIEWED 等。 */
    private String eventType;

    /** 操作者角色：ACC 六方角色 CONSUMER / MERCHANT / SUPPLIER / WORKER / REGULATOR / OPERATOR。 */
    private String actorRole;

    /** 操作者账号（系统动作为 null）。 */
    private Long actorId;

    /** 备注（可空）。 */
    private String note;

    /** 业务发生时刻（UTC 墙钟），时间轴升序依据。 */
    private LocalDateTime occurredAt;

    /** 落库时刻（UTC 墙钟）。 */
    private LocalDateTime createdAt;

    public long getEventId() {
        return eventId;
    }

    public void setEventId(long eventId) {
        this.eventId = eventId;
    }

    public long getOrderId() {
        return orderId;
    }

    public void setOrderId(long orderId) {
        this.orderId = orderId;
    }

    public String getEventType() {
        return eventType;
    }

    public void setEventType(String eventType) {
        this.eventType = eventType;
    }

    public String getActorRole() {
        return actorRole;
    }

    public void setActorRole(String actorRole) {
        this.actorRole = actorRole;
    }

    public Long getActorId() {
        return actorId;
    }

    public void setActorId(Long actorId) {
        this.actorId = actorId;
    }

    public String getNote() {
        return note;
    }

    public void setNote(String note) {
        this.note = note;
    }

    public LocalDateTime getOccurredAt() {
        return occurredAt;
    }

    public void setOccurredAt(LocalDateTime occurredAt) {
        this.occurredAt = occurredAt;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}