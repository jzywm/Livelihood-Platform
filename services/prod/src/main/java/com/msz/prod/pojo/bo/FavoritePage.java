package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 我的收藏分页结果（用例输出）：跨月单表查询后在应用层归并分页与 {@code total}，
 * 避免用例直接返回 {@code PageResult<bo>}（G-09 要求最内层类型以 {@code View} 结尾）。
 *
 * @param items    当前页（跨月归并、已排序、已切页）
 * @param total    当月 + 上月的单表 {@code COUNT(*)} 之和
 * @param page     归一后的页码
 * @param pageSize 归一后的每页条数（≤100）
 */
public record FavoritePage(List<FavoriteSummary> items, long total, int page, int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public FavoritePage {
        items = items == null ? List.of() : List.copyOf(items);
    }
}