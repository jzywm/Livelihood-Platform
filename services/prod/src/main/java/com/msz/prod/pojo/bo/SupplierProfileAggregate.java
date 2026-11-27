package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 供应商主页聚合（用例输出）：对应契约 {@code SupplierProfileResult} 的
 * {@code supplierProfile} / {@code creditDims} / {@code items} 三段。
 *
 * <p><b>{@code qualifications} 不在这里</b>：C-09 裁剪后无资质权威源，视图层固定返回空数组
 * {@code []}（task 6.1 / 6.4），用例不伪造资质数据。{@code creditDims} 为空表示「主体存在但
 * 信用维度缺项」，与「主体无信用记录」是两件事（后者 {@code creditScore=0.0} 且列表为空）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；两个列表为不可变副本。</p>
 */
public record SupplierProfileAggregate(
        SupplierProfileSummary profile,
        List<CreditDimValue> creditDims,
        List<MarketItemSummary> items) {

    /** 列表字段归一为不可变副本。 */
    public SupplierProfileAggregate {
        creditDims = creditDims == null ? List.of() : List.copyOf(creditDims);
        items = items == null ? List.of() : List.copyOf(items);
    }
}