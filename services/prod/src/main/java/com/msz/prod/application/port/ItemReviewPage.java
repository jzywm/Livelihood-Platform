package com.msz.prod.application.port;

import java.util.List;

/**
 * 单品评价只读聚合（PRD-5，契约 {@code ItemReviewPage}）。
 *
 * <p>字段与 TRADE 内部读通道 {@code GET /trade/internal/items/{itemId}/reviews} 的响应
 * <b>同形</b>（design D5）：PROD 只直传、不做二次映射。读失败按「取不到就是没有」降级为
 * {@link #empty(String, int, int)}（{@code reviewCount=0}、{@code items=[]}、{@code positiveRate}
 * 缺省），<b>不把商品详情整体打成 5xx</b>（D28/D29）。</p>
 *
 * @param itemId       商品编号
 * @param reviewCount  评价总数（全量，不受分页影响；读不到时为 0）
 * @param positiveRate 好评率（0~1 四位小数字符串；无评价或读失败时 {@code null} = 缺省）
 * @param page         当前页码（1 起始）
 * @param pageSize     每页条数（1~100）
 * @param total        分页总条数（与 {@code reviewCount} 同源）
 * @param items        当前页评价列表
 */
public record ItemReviewPage(
        String itemId,
        int reviewCount,
        String positiveRate,
        int page,
        int pageSize,
        long total,
        List<ItemReviewEntry> items) {

    /** 评价列表归一为不可变副本。 */
    public ItemReviewPage {
        items = items == null ? List.of() : List.copyOf(items);
    }

    /**
     * 合法空聚合（读失败 / TRADE 无评价）：只把「取不到」表达成空，不伪造评价与好评率。
     *
     * @param itemId   商品编号
     * @param page     已归一的页码
     * @param pageSize 已归一的每页条数
     * @return {@code reviewCount=0}、{@code total=0}、{@code positiveRate=null}、{@code items=[]}
     */
    public static ItemReviewPage empty(String itemId, int page, int pageSize) {
        return new ItemReviewPage(itemId, 0, null, page, pageSize, 0L, List.of());
    }
}