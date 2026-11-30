package com.msz.trade.application.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.pojo.vo.ItemReviewPageView;
import com.msz.trade.pojo.vo.ItemReviewView;
import com.msz.trade.testsupport.InMemoryTradeDb;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.2 的应用层验收（内存互评表）。
 *
 * <p><b>覆盖口径</b>（tasks.md 7.2 / spec「单商品评价内部读通道」/ Ruling 4）：
 * 有效聚合（{@code reviewCount} / 四位小数字符串 {@code positiveRate} / 分页列表）、
 * 无评价空聚合（{@code reviewCount=0} + {@code "0.0000"}）、商品隔离、分页、字段映射。</p>
 */
@DisplayName("任务 7.2：单品评价内部读聚合（内存替身）")
class ItemReviewQueryServiceTest {

    private static final String ITEM_ID = "item_20260901001";
    private static final String OTHER_ITEM = "item_20260901002";

    private InMemoryTradeDb db;
    private ItemReviewQueryService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        service = new ItemReviewQueryService(db.tradeReviewDao());
    }

    @Test
    @DisplayName("7.2 有效聚合：reviewCount=4、positiveRate=0.5000（rating>=4 占比）、列表按时间倒序、字段与 PROD 同形")
    void aggregatesCountPositiveRateAndPageItems() {
        seedReview(101L, ITEM_ID, 5, "很好吃", at(1));
        seedReview(102L, ITEM_ID, 4, "不错", at(2));
        seedReview(103L, ITEM_ID, 3, "一般", at(3));
        seedReview(104L, ITEM_ID, 2, null, at(4));
        seedReview(105L, OTHER_ITEM, 5, "别的商品", at(5));

        ItemReviewPageView page = service.page(ITEM_ID, 1, 20);

        assertThat(page.itemId()).isEqualTo(ITEM_ID);
        assertThat(page.reviewCount()).as("只统计该 item_id").isEqualTo(4);
        assertThat(page.total()).isEqualTo(4);
        assertThat(page.page()).isEqualTo(1);
        assertThat(page.pageSize()).isEqualTo(20);
        assertThat(page.positiveRate()).as("2/4 = 0.5，四位小数补零").isEqualTo("0.5000");
        assertThat(page.items()).hasSize(4);
        assertThat(page.items()).extracting(ItemReviewView::rating)
                .as("时间倒序（最新在前）").containsExactly(2, 3, 4, 5);

        ItemReviewView newest = page.items().get(0);
        assertThat(newest.reviewId()).isEqualTo("trev_104");
        assertThat(newest.orderId()).as("订单号 O- 前缀").startsWith("O-");
        assertThat(newest.content()).as("无评价内容回空串（契约类型是 string）").isEmpty();
        assertThat(newest.buyerNameMasked()).as("脱敏，不透出完整账号").startsWith("用户***")
                .doesNotContain("4104");
        assertThat(newest.createdAt()).isNotNull();
    }

    @Test
    @DisplayName("7.2 无评价：200 空聚合 —— reviewCount=0、positiveRate=\"0.0000\"、items 为空、total=0")
    void emptyAggregationForItemWithoutReviews() {
        seedReview(201L, OTHER_ITEM, 5, null, at(1));

        ItemReviewPageView page = service.page(ITEM_ID, 1, 20);

        assertThat(page.reviewCount()).isZero();
        assertThat(page.total()).isZero();
        assertThat(page.positiveRate()).as("Ruling 4：无评价固定 0.0000（不是 null / \"0\"）")
                .isEqualTo("0.0000");
        assertThat(page.items()).isEmpty();
    }

    @Test
    @DisplayName("7.2 分页：5 条评价、pageSize=2、page=2 返回第 3~4 条，reviewCount/total 仍是全量 5")
    void paginationKeepsFullCount() {
        for (int index = 1; index <= 5; index++) {
            seedReview(300L + index, ITEM_ID, 5, "c" + index, at(index));
        }

        ItemReviewPageView page = service.page(ITEM_ID, 2, 2);

        assertThat(page.page()).isEqualTo(2);
        assertThat(page.pageSize()).isEqualTo(2);
        assertThat(page.reviewCount()).as("全量，不受分页影响").isEqualTo(5);
        assertThat(page.total()).isEqualTo(5);
        assertThat(page.items()).hasSize(2);
        assertThat(page.items()).extracting(ItemReviewView::rating).containsExactly(5, 5);
        assertThat(page.positiveRate()).isEqualTo("1.0000");
    }

    @Test
    @DisplayName("7.2 分页参数越界：page<1 夹到 1、pageSize>100 夹到 100、pageSize<1 回 20（不报 4xx）")
    void clampsPaginationParameters() {
        ItemReviewPageView low = service.page(ITEM_ID, 0, 0);
        assertThat(low.page()).isEqualTo(1);
        assertThat(low.pageSize()).isEqualTo(20);

        ItemReviewPageView high = service.page(ITEM_ID, 1, 500);
        assertThat(high.pageSize()).isEqualTo(100);
        assertThat(high.page()).isEqualTo(1);
    }

    @Test
    @DisplayName("7.2 好评率精度：1/3 → 0.3333、13/16 → 0.8125（HALF_UP、四位小数）")
    void positiveRateUsesScaleFourHalfUp() {
        assertThat(ItemReviewQueryService.positiveRate(1, 3)).isEqualTo("0.3333");
        assertThat(ItemReviewQueryService.positiveRate(13, 16)).isEqualTo("0.8125");
        assertThat(ItemReviewQueryService.positiveRate(2, 3)).isEqualTo("0.6667");
        assertThat(ItemReviewQueryService.positiveRate(0, 0)).isEqualTo("0.0000");
    }

    @Test
    @DisplayName("7.2 商品号为空 → 400 + 1001（不返回 404/500）")
    void blankItemIdIsRejectedWith1001() {
        assertThatThrownBy(() -> service.page("  ", 1, 20))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_MISSING));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private void seedReview(long reviewId, String itemId, int rating, String comment, LocalDateTime createdAt) {
        TradeReviewEntity review = new TradeReviewEntity();
        review.setReviewId(reviewId);
        review.setOrderId(880_000L + reviewId);
        review.setItemId(itemId);
        review.setReviewerId(4_000L + reviewId);
        review.setRevieweeId(2001L);
        review.setRating(rating);
        review.setComment(comment);
        review.setCreatedAt(createdAt);
        db.tradeReviewDao().insert(review);
    }

    private static LocalDateTime at(int minute) {
        return LocalDateTime.of(2026, 11, 25, 10, minute);
    }
}