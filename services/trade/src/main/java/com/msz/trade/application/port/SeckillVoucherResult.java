package com.msz.trade.application.port;

/**
 * 秒杀凭证核销结果（PROD 成功的响应体 {@code data}，逐字段同名，不做名称映射）。
 *
 * <p>字段名与 PROD 内部核销接口严格一致（C-18）：{@code actId} / {@code itemId} /
 * {@code quantity}。其中 {@code itemId} 是 TRADE 侧「与 {@code itemId} 匹配」三性校验的唯一依据
 * （PROD 不代判，见 C-18）。
 *
 * @param actId    活动编号
 * @param itemId   活动关联商品（必须等于下单商品，否则 {@code 422 + 3007}）
 * @param quantity 凭证件数
 */
public record SeckillVoucherResult(String actId, String itemId, int quantity) {
}