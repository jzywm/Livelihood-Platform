package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * 待审核商品一行（用例输出）：对应契约 {@code ItemReviewTaskItem}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemReviewTaskItem(
        String itemId,
        String name,
        String category,
        BigDecimal price,
        String unit,
        Instant createdAt) {
}
