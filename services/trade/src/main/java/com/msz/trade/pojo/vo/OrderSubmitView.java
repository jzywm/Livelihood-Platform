package com.msz.trade.pojo.vo;

/**
 * {@code POST /trade/orders} 成功出参（openapi.yaml {@code OrderSubmitResult}）。
 *
 * <p>{@code escrowStatus} 固定取 {@code EscrowStatus} 枚举的 {@code FROZEN}——下单即 1:1 建托管，
 * 金额等于订单总额、状态冻结（Ruling 6 / er.md §6.2）。{@code orderId} 是 API 业务号
 * {@code "O-" + 雪花 id}（Ruling 1），不暴露裸 bigint。</p>
 *
 * @param orderId     订单号（{@code O-<雪花 id>}）
 * @param escrowStatus 托管状态（本 operation 固定 {@code FROZEN}）
 */
public record OrderSubmitView(String orderId, String escrowStatus) {
}