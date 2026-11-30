package com.msz.trade.pojo.vo;

import java.time.LocalDateTime;

/**
 * 订单时间轴事件（openapi {@code OrderEvent}）。
 *
 * <p><b>{@code status} 是「事件发生后的订单状态」</b>，由 {@code event_type} 确定性派生
 * （design D2 / Ruling 7，不落列）：CREATED→PENDING_PAYMENT、PAID→PAID、CANCELLED→CLOSED、
 * SHIPPED→SHIPPED、ACCEPTED→COMPLETED、REJECTED→REFUNDING、REVIEWED→COMPLETED。</p>
 *
 * <p>{@code actorRole} 取 ACC 六方角色词表；{@code note} 可空（系统动作才写原因）；
 * {@code occurredAt} 是时间轴的排序键。</p>
 *
 * @param eventId    事件编号（该订单时间轴内唯一，{@code evt_<雪花 id>}）
 * @param orderId    订单号（{@code O-<雪花 id>}）
 * @param status     事件后的订单状态
 * @param actorRole  操作者角色（{@code CONSUMER} 等六方角色）
 * @param occurredAt 发生时间（UTC 墙钟，时间轴升序）
 * @param note       备注（可空）
 */
public record OrderEventView(
        String eventId,
        String orderId,
        String status,
        String actorRole,
        LocalDateTime occurredAt,
        String note) {
}