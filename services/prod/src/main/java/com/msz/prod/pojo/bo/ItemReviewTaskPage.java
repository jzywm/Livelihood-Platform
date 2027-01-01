package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 待审核商品分页结果（用例输出）；分页夹紧由 {@code PageWindows} 完成。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemReviewTaskPage(
        List<ItemReviewTaskItem> items,
        long total,
        int page,
        int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public ItemReviewTaskPage {
        items = items == null ? List.of() : List.copyOf(items);
    }
}
