package com.msz.cred.pojo.vo;

import java.math.BigDecimal;

/**
 * 单个信用分维度响应（契约 {@code ScoreDim}，openapi.yaml:1052）。
 *
 * @param name   维度名（M1：基础合规 / 经营行为）
 * @param weight 权重 0~1
 * @param score  维度分 0~100
 */
public record ScoreDimView(String name, BigDecimal weight, BigDecimal score) {
}