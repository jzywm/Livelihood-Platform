package com.msz.prod.support;

import com.msz.prod.application.port.ItemReviewEntry;
import com.msz.prod.application.port.ItemReviewPage;
import com.msz.prod.application.port.ItemReviewReadPort;
import java.util.List;

/**
 * {@link ItemReviewReadPort} 的测试假件（不连 TRADE）：可返回一条固定聚合、按请求分页回显，
 * 或按 {@link #failWith(RuntimeException)} 模拟通道失败，供 P-53「读失败降级空聚合」断言。
 */
public final class FakeItemReviewReadPort implements ItemReviewReadPort {

    private ItemReviewPage page;

    private RuntimeException failure;

    private boolean echoPaging;

    private int lastPage;

    private int lastPageSize;

    /** 设定成功返回的聚合。 */
    public FakeItemReviewReadPort returns(ItemReviewPage page) {
        this.page = page;
        this.echoPaging = false;
        return this;
    }

    /**
     * 构造一个带一条评价的成功聚合（固定 1/20 分页）。
     *
     * @param itemId 商品号
     * @return 本假件（链式）
     */
    public FakeItemReviewReadPort returnsSingleReview(String itemId) {
        return returns(new ItemReviewPage(itemId, 1, "1.0000", 1, 20, 1L,
                List.of(new ItemReviewEntry("rv_1", "O-1", 5, "到货快", "李**",
                        "2026-09-05T10:00:00Z"))));
    }

    /**
     * 构造一个按请求分页回显的成功聚合（模拟 TRADE 已归一后的响应），并记录请求分页。
     *
     * @param itemId 商品号
     * @return 本假件（链式）
     */
    public FakeItemReviewReadPort echoPagingWithSingleReview(String itemId) {
        this.echoPaging = true;
        this.page = new ItemReviewPage(itemId, 1, "1.0000", 1, 20, 1L,
                List.of(new ItemReviewEntry("rv_1", "O-1", 5, "到货快", "李**",
                        "2026-09-05T10:00:00Z")));
        return this;
    }

    /** 设定调用即抛的异常（模拟 TRADE 401 / 超时 / 5xx）。 */
    public FakeItemReviewReadPort failWith(RuntimeException error) {
        this.failure = error;
        return this;
    }

    /** 最近一次请求的页码（断言调用方已夹紧）。 */
    public int lastPage() {
        return lastPage;
    }

    /** 最近一次请求的每页条数（断言调用方已夹紧）。 */
    public int lastPageSize() {
        return lastPageSize;
    }

    @Override
    public ItemReviewPage read(String itemId, int requestedPage, int requestedPageSize) {
        lastPage = requestedPage;
        lastPageSize = requestedPageSize;
        if (failure != null) {
            throw failure;
        }
        if (page == null) {
            return ItemReviewPage.empty(itemId, requestedPage, requestedPageSize);
        }
        if (!echoPaging) {
            return page;
        }
        return new ItemReviewPage(page.itemId(), page.reviewCount(), page.positiveRate(),
                requestedPage, requestedPageSize, page.total(), page.items());
    }
}