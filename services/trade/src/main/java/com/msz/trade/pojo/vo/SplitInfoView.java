package com.msz.trade.pojo.vo;

import java.math.BigDecimal;

/**
 * 分账信息（openapi {@code SplitInfo}），按 design D10 实现回注 / Ruling 8：
 * {@code feeAmount = round(total_amount × fee_rate, 2)}、{@code goodsAmount = total_amount − feeAmount}。
 *
 * <p><b>{@code status} 恒 {@code PENDING}</b>：SETTLE 已随裁剪移除，本期只触发分账出口、不执行；
 * 金额可算、执行不可，故不能谎报 {@code SUCCESS}。{@code splitId} 不返回——权威在 SETTLE，
 * 本服务没有可回显的真实分账单号。</p>
 *
 * <p>两个金额均为 {@link BigDecimal}（JSON number），与契约 {@code type: number} 一致（design D13）。</p>
 *
 * @param goodsAmount 卖方货款（元）
 * @param feeAmount   平台服务费（元）
 * @param status      分账状态（本期固定 {@code PENDING}）
 */
public record SplitInfoView(BigDecimal goodsAmount, BigDecimal feeAmount, String status) {
}