package com.msz.delivery.pojo.vo;

/**
 * 骑手位置心跳受理结果（契约 {@code RiderLocationAck}：{@code {orderId, acceptedAt}}）。
 *
 * <p>{@code acceptedAt} 是<b>服务端受理时刻</b>（UTC，ISO-8601 带 {@code Z}），不是客户端
 * {@code at}——契约与 design 的风险条都要求哈希链与去重使用服务端时间。</p>
 *
 * @param orderId    配送单号
 * @param acceptedAt 服务端受理时间（{@code yyyy-MM-dd'T'HH:mm:ss.SSS'Z'}）
 */
public record RiderLocationAckView(String orderId, String acceptedAt) {
}