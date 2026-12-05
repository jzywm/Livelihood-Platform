package com.msz.delivery.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * {@code delivery_order_event} 行载体（er.md v1.3 §6.2 数据字典 / §7.2 表设计说明书）。
 *
 * <p><b>表名</b>：本期<b>单表</b> {@code delivery_order_event}（表名不带 {@code _YYYYMM} 后缀）；
 * 设计目标形态为随单同月分表 {@code delivery_order_event_YYYYMM}（er.md §5.2），
 * 分片键 {@code order_id} + {@code orderCreatedAt}（取订单 {@code created_at}），本期不启用路由（design D5）。</p>
 *
 * <p><b>只增不改</b>（P-02 / er.md §7.2）：事件行一旦写入不得 UPDATE / DELETE；仓储只提供追加，
 * 见 {@code repository/DeliveryOrderEventRepository}。{@code createdAt} 是入账时间、
 * <b>不是路由键</b>（路由用订单 {@code created_at} → {@code orderCreatedAt}）。</p>
 *
 * <p>枚举列以字符串承载（{@code action} / {@code fromStatus} / {@code toStatus} / {@code operatorType}），
 * 与 openapi/er.md 的枚举字面量一一对应；本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("delivery_order_event")
public class DeliveryOrderEventEntity {

    /** 事件 ID（雪花 ID，infra-idgen）；时间轴内嵌，无独立前缀输出。 */
    private long eventId;

    /** 所属配送单号（逻辑关联 delivery_order 非外键）。 */
    private String orderId;

    /** 处置动作（STATUS_CHANGE/ACCEPT/.../ALERT_RESOLVE/RESTORE，er.md §6.2）。 */
    private String action;

    /** 变更前状态（初始/催单无状态变更时为空）。 */
    private String fromStatus;

    /** 变更后状态（时间轴 status）。 */
    private String toStatus;

    /** 操作方（CONSUMER/MERCHANT/RIDER/OPS/SYSTEM）；库默认 SYSTEM。 */
    private String operatorType = "SYSTEM";

    /** 操作人编号（account/merchant/ops，审计留痕，脱敏）。 */
    private String operatorId;

    /** 原因留痕：拒单/取消/改派/异常恢复。 */
    private String reason;

    /** 事件发生时间（时间轴 at）。 */
    private LocalDateTime occurredAt;

    /** 入账时间（非路由键；库默认 CURRENT_TIMESTAMP(3)）。 */
    private LocalDateTime createdAt;

    public long getEventId() {
        return eventId;
    }

    public void setEventId(long eventId) {
        this.eventId = eventId;
    }

    public String getOrderId() {
        return orderId;
    }

    public void setOrderId(String orderId) {
        this.orderId = orderId;
    }

    public String getAction() {
        return action;
    }

    public void setAction(String action) {
        this.action = action;
    }

    public String getFromStatus() {
        return fromStatus;
    }

    public void setFromStatus(String fromStatus) {
        this.fromStatus = fromStatus;
    }

    public String getToStatus() {
        return toStatus;
    }

    public void setToStatus(String toStatus) {
        this.toStatus = toStatus;
    }

    public String getOperatorType() {
        return operatorType;
    }

    public void setOperatorType(String operatorType) {
        this.operatorType = operatorType;
    }

    public String getOperatorId() {
        return operatorId;
    }

    public void setOperatorId(String operatorId) {
        this.operatorId = operatorId;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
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