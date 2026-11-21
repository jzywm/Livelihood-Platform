package com.msz.cred.pojo.vo;

import java.math.BigDecimal;

/**
 * 单条扣分明细响应（契约 {@code ScoreDeduction}，openapi.yaml:1097）。
 *
 * @param reason     扣分原因
 * @param points     扣分（负值）
 * @param at         发生时间（ISO 文本）
 * @param appealable 是否可申诉（申诉复用 TICKET D-03）
 */
public record ScoreDeductionView(String reason, BigDecimal points, String at, boolean appealable) {
}