package com.msz.trade.application.port;

/**
 * 配送单商品行（DELIVERY {@code InternalOrderCreateRequest.items[]} 的元素）。
 *
 * <p><b>只有两个字段</b>：契约元素为 {@code {itemId, qty}}（{@code qty} 最小 1），
 * 不含金额、不含规格——DELIVERY 本期不计算、不结算金额（红线 R-01）。</p>
 *
 * @param itemId 商品编号（PROD {@code item_<雪花>}）
 * @param qty    数量（≥1）
 */
public record DeliveryItem(String itemId, int qty) {
}