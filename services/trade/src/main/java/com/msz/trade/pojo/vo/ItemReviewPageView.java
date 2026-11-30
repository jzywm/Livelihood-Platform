package com.msz.trade.pojo.vo;

import java.util.List;

/**
 * 单品评价聚合页（内部读通道 {@code GET /trade/internal/items/{itemId}/reviews}；
 * 与 PROD 契约 {@code ItemReviewPage} 字段名 / 类型 / 必填性逐字一致，PROD 侧直传不二次映射）。
 *
 * <p><b>口径</b>：{@code reviewCount} 为该商品评价总数（全量，不受分页影响）；
 * {@code positiveRate} 为好评率（{@code rating >= 4} 占比，<b>字符串</b>固定四位小数，
 * 如 {@code "0.8125"}）；无评价时 {@code reviewCount=0}、{@code positiveRate="0.0000"}、
 * {@code items} 为空数组、{@code total=0}（Ruling 4，不返回 4xx/5xx，不回 {@code null}）；
 * {@code page}/{@code pageSize} 按 openapi 缺省 1/20、上限 100；{@code total} 与
 * {@code reviewCount} 同源（分页口径）。</p>
 *
 * <p>字段名刻意与 PROD 的 {@code ItemReviewPage} 逐字相同（不是公共 {@code PageResult} 的
 * {@code list}），使 PROD 聚合只需直传、不做二次映射。</p>
 *
 * @param itemId      商品编号
 * @param reviewCount 评价总数（全量）
 * @param positiveRate 好评率（0~1 四位小数字符串）
 * @param page        当前页码（1 起始）
 * @param pageSize    每页条数
 * @param total       评价总条数（分页口径，与 {@code reviewCount} 同源）
 * @param items       当前页评价列表
 */
public record ItemReviewPageView(
        String itemId,
        int reviewCount,
        String positiveRate,
        int page,
        int pageSize,
        long total,
        List<ItemReviewView> items) {
}