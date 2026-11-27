package com.msz.prod.pojo.bo;

/**
 * 信用构成的一维（用例输出）：CRED {@code dims[]} 的只读快照，字段与契约
 * {@code creditDims[]}（{@code name} / {@code weight} / {@code score}）一一对应。
 *
 * <p>本类只承载数据、不含业务方法（G-08）；不落库、不做本地画像（R-05/C8）。</p>
 */
public record CreditDimValue(String name, double weight, double score) {
}