package com.msz.prod.controller.support;

import com.msz.prod.application.port.ItemReviewEntry;
import com.msz.prod.application.port.ItemReviewPage;
import com.msz.prod.pojo.vo.ItemReviewPageView;
import com.msz.prod.pojo.vo.ItemReviewView;

/**
 * 评价聚合 → {@link ItemReviewPageView} 的视图映射（PRD-5）。
 *
 * <p>字段逐字直传（design D5，不做二次映射）；本类只把用例输出换成响应 VO，
 * 不重算评价数、好评率或分页。</p>
 */
public final class ItemReviewViewMapper {

    private ItemReviewViewMapper() {
    }

    /** 用例输出映射。 */
    public static ItemReviewPageView toView(ItemReviewPage page) {
        return new ItemReviewPageView(
                page.itemId(),
                page.reviewCount(),
                page.positiveRate(),
                page.page(),
                page.pageSize(),
                page.total(),
                page.items().stream().map(ItemReviewViewMapper::toView).toList());
    }

    /** 单条评价映射。 */
    public static ItemReviewView toView(ItemReviewEntry entry) {
        return new ItemReviewView(
                entry.reviewId(),
                entry.orderId(),
                entry.rating(),
                entry.content(),
                entry.buyerNameMasked(),
                entry.createdAt());
    }
}