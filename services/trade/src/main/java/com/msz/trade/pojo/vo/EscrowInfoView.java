package com.msz.trade.pojo.vo;

import java.math.BigDecimal;

/**
 * 托管信息（openapi {@code EscrowInfo}）：只暴露托管单号、状态、金额与通道交易号。
 *
 * <p><b>不返回 {@code hash}</b>（存证哈希链，P-02，接口不暴露）；<b>不返回</b>任何平台账户余额或
 * 平台收款凭证字段——平台不沉淀资金（R-01 / spec「平台不留存资金」）。</p>
 *
 * <p>{@code escrowId} 按 er.md §5.4 输出 {@code esc_} 前缀业务号；{@code channelOrderNo} 可空
 * （模拟支付不产生通道流水）。</p>
 *
 * @param escrowId       托管单号（{@code esc_<雪花 id>}）
 * @param status         托管状态（{@code FROZEN} / {@code RELEASED} / {@code REFUNDED}）
 * @param amount         托管金额（元，= 订单总额）
 * @param channelOrderNo 通道交易号（可空，证据链）
 */
public record EscrowInfoView(
        String escrowId,
        String status,
        BigDecimal amount,
        String channelOrderNo) {
}