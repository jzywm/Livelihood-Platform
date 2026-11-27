package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * 选品广场一行（用例输出）：{@code item} 行 + 只读信用快照的合并结果。
 *
 * <p>字段只承载「渲染一行市场卡片」所需的数据：{@code itemId} 由 {@code item.item_id} 的
 * bigint 转 {@code item_} 前缀字符串；{@code price} 保留 {@link BigDecimal}（比较与格式化都在
 * 视图映射层做，{@code decimal(18,2)} 不转 {@code double}）；{@code traceComplete} 不在本类出现
 * ——C-09 裁剪后无溯源数据源，视图层恒输出 {@code false}（design D6 第 1 条）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；{@code imageKeys} 做不可变复制，避免调用方改原列表。</p>
 */
public record MarketItemSummary(
        String itemId,
        String name,
        String category,
        BigDecimal price,
        String unit,
        String supplierId,
        String supplierName,
        double creditScore,
        List<String> imageKeys,
        Instant createdAt) {

    /** 图片键列表归一为不可变副本（{@code null} → 空列表）。 */
    public MarketItemSummary {
        imageKeys = imageKeys == null ? List.of() : List.copyOf(imageKeys);
    }
}