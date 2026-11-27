package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 我的商品分页结果（用例输出）：与 {@link MarketSearchResult} 同形，避免用例直接返回
 * {@code PageResult<bo>}（G-09 的最内层类型必须以 View 结尾）。
 *
 * @param items    当前页
 * @param total    本人（+状态筛选）总行数
 * @param page     归一后的页码
 * @param pageSize 归一后的每页条数（≤100）
 */
public record MyItemPage(List<MyItemSummary> items, long total, int page, int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public MyItemPage {
        items = items == null ? List.of() : List.copyOf(items);
    }
}