package com.msz.prod.pojo.vo;

/**
 * 信用构成一维响应（契约 {@code creditDims[]}，字段 {@code name} / {@code weight} / {@code score}）。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record CreditDimensionView(String name, double weight, double score) {
}