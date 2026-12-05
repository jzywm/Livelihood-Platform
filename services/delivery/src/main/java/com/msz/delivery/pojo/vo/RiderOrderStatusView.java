package com.msz.delivery.pojo.vo;

/**
 * 骑手取货/送达上报结果（契约 {@code RiderOrderStatusResult}：{@code {orderId, status}}）。
 *
 * <p><b>{@code status} 是本次上报之后的订单状态</b>：{@code PICKUP} 不改变状态（仍 {@code DELIVERING}），
 * {@code DELIVERED} 返回 {@code DELIVERED}（design D4：本期只可达 {@code DELIVERING} →
 * {@code DELIVERED}）。契约要求两字段必填，故不返回 {@code null}。</p>
 *
 * @param orderId 配送单号
 * @param status  上报后的订单状态（{@code DeliveryOrderStatus}）
 */
public record RiderOrderStatusView(String orderId, String status) {
}