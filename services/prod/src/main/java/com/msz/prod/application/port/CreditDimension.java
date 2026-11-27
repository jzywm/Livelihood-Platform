package com.msz.prod.application.port;

/**
 * 信用构成的一维（只读值对象）：对应 CRED {@code CreditScoreResult.dims[]} 的 {@code ScoreDim}。
 *
 * <p>{@code name} / {@code weight} / {@code score} 与源契约同名字段一一对应，不做二次解释；
 * {@code weight} 是 0~1 的权重（缺失时客户端按 {@code 0} 传入，不臆造权重）。本类型不可变，
 * 只随一次调用存活，<b>不落库、不落权威数据副本</b>（R-05/C8）。</p>
 *
 * @param name   维度名（如「基础合规」「经营行为」）
 * @param weight 权重（0~1）
 * @param score  该维度得分（0~100）
 */
public record CreditDimension(String name, double weight, double score) {

    /** 维度名归一：{@code null} 视为空串，避免下游渲染出 {@code null}。 */
    public CreditDimension {
        name = name == null ? "" : name.trim();
    }
}