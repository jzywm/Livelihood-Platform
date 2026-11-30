package com.msz.trade.application.port;

import java.math.BigDecimal;

/**
 * 分账命令（{@link SplitPort#execute(SplitCommand)} 的入参；design D10）。
 *
 * <p>字段与 {@code SplitInfo}（trade {@code openapi.yaml}）的可计算部分对齐：
 * {@code goodsAmount} = 卖方货款、{@code feeAmount} = 平台服务费。{@code splitId} 属执行结果，
 * 本期桩不产生（{@code split} 回 {@code PENDING}、{@code splitId} 不输出）。</p>
 *
 * @param orderId     交易订单号
 * @param goodsAmount 卖方货款（元）
 * @param feeAmount   平台服务费（元，按 {@code trade.fee-rate} 计算）
 */
public record SplitCommand(String orderId, BigDecimal goodsAmount, BigDecimal feeAmount) {
}
