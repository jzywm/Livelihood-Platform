package com.msz.prod.application.port;

/**
 * 单品评价只读端口（PRD-5）：PROD → TRADE 内部读通道的唯一出口。
 *
 * <p>评价<b>写入归 TRADE</b>（D23），PROD 只做只读聚合、不自存副本；实现类只允许 GET，
 * 不提供任何写 TRADE 评价的方法。通道失败（超时 / 4xx / 5xx / 信封不合法）由实现类抛出，
 * 由用例按契约降级为 {@link ItemReviewPage#empty(String, int, int)}（D28/D29），
 * 不把商品详情整体打成 5xx。</p>
 */
public interface ItemReviewReadPort {

    /**
     * 读取单品评价聚合。
     *
     * @param itemId   商品编号（{@code item_} 前缀，原样传给 TRADE 内部接口）
     * @param page     页码（≥1，调用方已归一）
     * @param pageSize 每页条数（1~100，调用方已归一）
     * @return 与 TRADE 内部响应同形的评价聚合
     * @throws RuntimeException 通道不可用 / 响应不合法（由用例降级为空聚合）
     */
    ItemReviewPage read(String itemId, int page, int pageSize);
}