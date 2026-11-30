package com.msz.trade.pojo.vo;

import java.time.LocalDateTime;

/**
 * {@code POST /trade/orders/{orderId}/pay} 出参（openapi.yaml {@code PayResult}）。
 *
 * <p>{@code status} 只产生 {@code PAID}；{@code simulated} 固定 {@code true}（模拟通道，不接三方、
 * 不产生真实资金流转）；{@code paidAt} 是<b>首次</b>支付成功时刻，重复支付返回同一值、不改写
 * （Ruling 5 / spec「重复支付幂等」）。时间由 Jackson 的 JSR-310 模块序列化为 ISO-8601 字符串
 * （{@code date-time}）。</p>
 *
 * @param orderId   订单号（{@code O-<雪花 id>}）
 * @param status    支付后状态（固定 {@code PAID}）
 * @param paidAt    首次支付成功时刻（UTC 墙钟）
 * @param simulated 是否模拟支付（固定 {@code true}）
 */
public record PayView(String orderId, String status, LocalDateTime paidAt, boolean simulated) {
}