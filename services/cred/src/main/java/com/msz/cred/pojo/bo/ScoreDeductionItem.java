package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 单条扣分明细（应用层结果，对应契约 {@code ScoreDeduction}）。
 *
 * <p>{@code at} 原样保留库内 JSON 的时间文本（不在应用层重排格式）；{@code appealable} 是
 * 「可申诉」标记（申诉复用 TICKET D-03，er.md §6.7）。</p>
 *
 * @param reason     扣分原因
 * @param points     扣分（负值）
 * @param at         发生时间（ISO 文本）
 * @param appealable 是否可申诉
 */
public record ScoreDeductionItem(String reason, BigDecimal points, String at, boolean appealable) {
}