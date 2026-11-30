package com.msz.trade.application.port;

/**
 * 建配送单命令（{@link DeliveryPort#createForOrder(DeliveryCommand)} 的入参；design D9）。
 *
 * <p>字段取 design D9 原文的 {@code createForOrder(orderId, itemId, qty)} 三项；DELIVERY
 * 建单契约尚未提供（{@code P-34}），因此<b>不</b>自拟收件地址、收货人等契约未定字段。</p>
 *
 * @param orderId 交易订单号
 * @param itemId  商品编号
 * @param qty     数量
 */
public record DeliveryCommand(String orderId, String itemId, int qty) {
}
