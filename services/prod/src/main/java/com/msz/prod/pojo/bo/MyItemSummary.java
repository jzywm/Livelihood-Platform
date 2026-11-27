package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * 我的商品一行（用例输出）：对应契约 {@code ItemListItem} 的可用字段。
 *
 * <p>{@code status} 五值直接取 {@code item.status} 字面量（DRAFT / REVIEWING / LISTED /
 * DELISTED / FORCE_DELISTED），枚举校验在用例入口完成；本类不引 domain 类型（D2 硬边界）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record MyItemSummary(
        String itemId,
        String name,
        String category,
        BigDecimal price,
        String unit,
        String status,
        Instant createdAt) {
}