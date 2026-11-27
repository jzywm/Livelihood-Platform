package com.msz.prod.pojo.dto;

/**
 * 秒杀下单请求体（契约 {@code SeckillOrderRequest}，{@code required: [quantity]}）。
 *
 * <p>{@code quantity} 是单次购买件数（≥1，且不得超过活动 {@code purchaseLimit}；每账号每活动仅一单）：
 * {@code null} / {@code < 1} → {@code 1002}；超过限购 / 售罄 / 活动非 {@code ONGOING} → {@code 3007}。
 * 用 {@link Integer} 而非 {@code int} 才能区分「缺字段」与「0」。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param quantity 购买件数（契约 {@code minimum: 1}）
 */
public record SeckillOrderBody(Integer quantity) {
}