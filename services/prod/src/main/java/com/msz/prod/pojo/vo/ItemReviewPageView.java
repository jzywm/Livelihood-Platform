package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 单品评价只读聚合（契约 {@code ItemReviewPage}，PRD-5）。
 *
 * <p>{@code reviewCount} / {@code total} 为全量口径，{@code items} 是当前页；
 * {@code positiveRate} 可缺省（无评价或读失败时 {@code null}，由 {@link JsonInclude}
 * 省略，前端按「暂无评分」渲染）。评价写入归 TRADE（D23），PROD 只读聚合。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ItemReviewPageView(
        String itemId,
        int reviewCount,
        String positiveRate,
        int page,
        int pageSize,
        long total,
        List<ItemReviewView> items) {
}