package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 商品详情中的 {@code item} 段（契约 {@code ItemDetail}）。
 *
 * <p><b>{@code traceCode} / {@code riskNotice} 不在本类</b>：两者都无权威数据源（C-09 已废弃），
 * 不构造字段即不会出现 {@code "traceCode": null} 这类占位（task 6.1）——契约里两者都是非必填。
 * {@code batchId} 原样输出 {@code item.batch_id} 存量值（不校验存在性）。</p>
 *
 * <p>{@code unit} / {@code spec} 可空，空值不输出。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ItemDetailView(
        String itemId,
        String name,
        String category,
        String price,
        String unit,
        String spec,
        List<String> images,
        String batchId,
        List<String> reportKeys,
        double creditScore,
        String supplierId,
        String supplierName,
        String status) {
}