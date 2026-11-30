package com.msz.trade.pojo.vo;

import java.time.LocalDateTime;

/**
 * {@code POST /trade/orders/{orderId}/ship} 出参（openapi.yaml {@code ShipResult}）。
 *
 * <p>{@code status} 只产生 {@code SHIPPED}；{@code shippedAt} 是本次发货时刻
 * （{@code order.shipped_at}，与条件更新的 {@code SET} 同值）。</p>
 *
 * @param orderId   订单号（{@code O-<雪花 id>}）
 * @param status    发货后状态（固定 {@code SHIPPED}）
 * @param shippedAt 发货时刻（UTC 墙钟）
 */
public record ShipView(String orderId, String status, LocalDateTime shippedAt) {
}