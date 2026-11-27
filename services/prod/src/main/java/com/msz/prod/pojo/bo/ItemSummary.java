package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 商品详情中的 {@code item} 段（用例输出）：对应契约 {@code ItemDetail}。
 *
 * <p><b>为什么没有 {@code traceCode} / {@code riskNotice}</b>：C-09 裁剪后两者均无权威数据源，
 * 契约里都是非必填，故本类不设该字段、视图层也不输出（不以 {@code null} 占位，design D6 第 4 条）。
 * {@code batchId} 取 {@code item.batch_id} 存量值，用例<b>不校验</b>存在性（无批次权威源）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；列表字段为不可变副本。</p>
 */
public record ItemSummary(
        String itemId,
        String name,
        String category,
        BigDecimal price,
        String unit,
        String spec,
        List<String> imageKeys,
        List<String> reportKeys,
        String batchId,
        String supplierId,
        String status) {

    /** 图片/报告键列表归一为不可变副本。 */
    public ItemSummary {
        imageKeys = imageKeys == null ? List.of() : List.copyOf(imageKeys);
        reportKeys = reportKeys == null ? List.of() : List.copyOf(reportKeys);
    }
}