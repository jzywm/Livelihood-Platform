package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 选品广场分页结果（用例输出）：{@code PageResult} 的夹紧语义在用例内完成，
 * 控制器只按本结果重新组装 {@code PageResult<MarketItemView>}（G-09 要求内层类型以 View 结尾，
 * 故用例不直接返回 {@code PageResult<bo>}）。
 *
 * @param items    当前页（已按白名单维度排序、已过滤）
 * @param total    过滤后的总行数
 * @param page     归一后的页码（≥1）
 * @param pageSize 归一后的每页条数（1~100）
 */
public record MarketSearchResult(List<MarketItemSummary> items, long total, int page, int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public MarketSearchResult {
        items = items == null ? List.of() : List.copyOf(items);
    }
}