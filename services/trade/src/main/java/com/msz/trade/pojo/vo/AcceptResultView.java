package com.msz.trade.pojo.vo;

/**
 * {@code POST /trade/orders/{orderId}/accept} 成功出参（openapi {@code AcceptResult}）。
 *
 * <p><b>{@code action} 口径</b>（Ruling 3）：{@code ACCEPTED → RELEASE}（全额放款 + 互评入口）；
 * {@code PARTIAL_REJECT} / {@code FULL_REJECT → REFUND}（拒收转退款，本期只把订单置
 * {@code REFUNDING}，退款 operation 不在交付面）。</p>
 *
 * <p>{@code status} 只产生 {@code COMPLETED} 或 {@code REFUNDING} 两值：验收通过即完成；
 * 拒绝验收停在退款中（D8 事实终态）。</p>
 *
 * <p><b>{@code accepted_at} 语义</b>：= 验收动作时刻，<b>通过 / 拒绝均写</b>（er.md §6.1
 * 「验收时间」按动作发生时刻理解；9.1 回写 er.md 时同步该口径）。</p>
 *
 * @param orderId 订单号（{@code O-<雪花 id>}）
 * @param status  验收后的订单状态（{@code COMPLETED} / {@code REFUNDING}）
 * @param action  后续动作（{@code RELEASE} / {@code REFUND}）
 */
public record AcceptResultView(String orderId, String status, String action) {
}