package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 单个信用分维度（应用层结果，对应契约 {@code ScoreDim}）。
 *
 * <p>{@code weight} 可空：契约 {@code ScoreDim} 的必填项只有 {@code name} / {@code score}；
 * M1 两维由 {@code domain/service/ScoreDimPolicy} 给出权重。</p>
 *
 * @param name   维度名（M1：基础合规 / 经营行为）
 * @param weight 权重 0~1
 * @param score  维度分 0~100
 */
public record ScoreDimItem(String name, BigDecimal weight, BigDecimal score) {
}