package com.msz.trade.application.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.port.ReviewScoreCommand;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.testsupport.FailingCredScorePort;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.1 的应用层验收（不连库、不连 Redis：内存互评表 + 端口替身）。
 *
 * <p><b>覆盖口径</b>（逐条对应 tasks.md 7.1 / spec「交易互评与信用联动」/ Ruling 1~3）：
 * 首次成功（{@code trev_} 前缀、行字段、CRED {@code bizId/points/subjectType}）、同方第二次 3007、
 * 未完成订单 3007、非双方 403、买卖双方各一次、评分越界 1002、CRED 失败不阻断（行已提交 + WARN）。</p>
 */
@DisplayName("任务 7.1：交易互评（内存替身）")
class ReviewCommandServiceTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";

    private InMemoryTradeDb db;
    private RecordingCredScorePort cred;
    private ReviewCommandService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        cred = new RecordingCredScorePort();
        service = newService(cred);
    }

    private ReviewCommandService newService(com.msz.trade.application.port.CredScorePort port) {
        return com.msz.trade.testsupport.TradeServiceFixture.reviewService(db.orderDao(), db, db.tradeReviewDao(), port,
                new SequenceIdGenerator());
    }

    @Test
    @DisplayName("7.1 首次互评成功：trev_ 前缀、行字段正确、CRED subjectId=卖家 / MERCHANT / points=+5 / bizId=reviewId")
    void buyerFirstReviewSucceedsAndReportsCredEvent() {
        OrderEntity order = seedOrder("COMPLETED");

        String reviewId = service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                new TradeReviewBody(5, "货真价实，发货及时", List.of("oss://ev/review-1.jpg")));

        assertThat(reviewId).as("Ruling 2：trev_ + 雪花 review_id").startsWith("trev_");
        assertThat(reviewId.substring("trev_".length())).containsOnlyDigits();

        TradeReviewEntity row = db.tradeReviewDao().selectByOrderIdAndReviewer(order.getOrderId(), BUYER);
        assertThat(row).isNotNull();
        assertThat(row.getReviewId()).isEqualTo(Long.parseLong(reviewId.substring("trev_".length())));
        assertThat(row.getOrderId()).isEqualTo(order.getOrderId());
        assertThat(row.getItemId()).as("item_id 冗余自订单（7.2 按商品聚合）").isEqualTo(ITEM_ID);
        assertThat(row.getReviewerId()).isEqualTo(BUYER);
        assertThat(row.getRevieweeId()).as("买家评卖家 → 被评价方是卖家").isEqualTo(SELLER);
        assertThat(row.getRating()).isEqualTo(5);
        assertThat(row.getComment()).isEqualTo("货真价实，发货及时");
        assertThat(row.getEvidenceKeys()).as("证据对象键以 JSON 列保存").contains("oss://ev/review-1.jpg");
        assertThat(row.getCreatedAt()).isNotNull();

        assertThat(cred.commands()).hasSize(1);
        ReviewScoreCommand report = cred.commands().get(0);
        assertThat(report.bizId()).as("bizId = 互评号（CRED 幂等键）").isEqualTo(reviewId);
        assertThat(report.subjectId()).as("subjectId = 被评价方").isEqualTo(Long.toString(SELLER));
        assertThat(report.subjectType()).as("被评价方是卖家 → MERCHANT（CRED SubjectType 拼写）")
                .isEqualTo("MERCHANT");
        assertThat(report.points()).as("P-38：rating=5 → +5").isEqualByComparingTo(new BigDecimal("5"));
    }

    @Test
    @DisplayName("7.1 卖方评买方：subjectType=PERSON；rating=3 → points=0、rating=2 → points=-5")
    void sellerReviewsBuyerWithPersonTypeAndRatingMapping() {
        OrderEntity order = seedOrder("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        service.review(orderNo, seller(), new TradeReviewBody(3, null, null));
        service.review(orderNo, buyer(), new TradeReviewBody(2, null, null));

        assertThat(db.reviewCount()).isEqualTo(2);
        ReviewScoreCommand sellerReport = cred.commands().get(0);
        assertThat(sellerReport.subjectId()).isEqualTo(Long.toString(BUYER));
        assertThat(sellerReport.subjectType()).as("被评价方是买家 → PERSON").isEqualTo("PERSON");
        assertThat(sellerReport.points()).as("rating=3 → 0").isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(cred.commands().get(1).points()).as("rating=2 → -5")
                .isEqualByComparingTo(new BigDecimal("-5"));
    }

    @Test
    @DisplayName("7.1 同方第二次互评 → 422 + 3007，该单该方互评行仍为 1 条")
    void secondReviewBySamePartyIsRejectedWith3007() {
        OrderEntity order = seedOrder("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        service.review(orderNo, buyer(), new TradeReviewBody(5, null, null));

        assertThatThrownBy(() -> service.review(orderNo, buyer(), new TradeReviewBody(4, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.reviewCount()).isEqualTo(1);
        assertThat(cred.commands()).as("重复互评不得二次上报 CRED").hasSize(1);
    }

    @Test
    @DisplayName("7.1 未完成订单（PENDING_ACCEPTANCE）互评 → 422 + 3007，不写任何行、不上报")
    void reviewOnUncompletedOrderIsRejectedWith3007() {
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");

        assertThatThrownBy(() -> service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                new TradeReviewBody(5, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.reviewCount()).isZero();
        assertThat(cred.commands()).isEmpty();
    }

    @Test
    @DisplayName("7.1 非交易双方 → 403 + 2002，不写任何行")
    void reviewByNonParticipantIsRejectedWith2002() {
        OrderEntity order = seedOrder("COMPLETED");

        assertThatThrownBy(() -> service.review(OrderNumbers.toApi(order.getOrderId()),
                new OrderActor(OTHER, "CONSUMER", false), new TradeReviewBody(5, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code()).isEqualTo(ErrorCode.FORBIDDEN));

        assertThat(db.reviewCount()).isZero();
    }

    @Test
    @DisplayName("7.1 监管角色（REGULATOR）不在互评放行名单 → 403 + 2002（写操作只认本人）")
    void regulatorCannotReview() {
        OrderEntity order = seedOrder("COMPLETED");

        assertThatThrownBy(() -> service.review(OrderNumbers.toApi(order.getOrderId()),
                new OrderActor(OTHER, "REGULATOR", true), new TradeReviewBody(5, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code()).isEqualTo(ErrorCode.FORBIDDEN));
    }

    @Test
    @DisplayName("7.1 评分越界（0 / 6）→ 400 + 1002，不写行（Ruling 1）")
    void ratingOutOfRangeIsRejectedWith1002() {
        OrderEntity order = seedOrder("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        for (int rating : new int[]{0, 6, -1}) {
            assertThatThrownBy(() -> service.review(orderNo, buyer(), new TradeReviewBody(rating, null, null)))
                    .as("rating=%s", rating)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                            .isEqualTo(ErrorCode.PARAM_FORMAT));
        }
        assertThat(db.reviewCount()).isZero();
    }

    @Test
    @DisplayName("7.1 CRED 上报抛异常（模拟 5xx/超时）：互评仍成功、行已提交、WARN 含「CRED 评分事件上报失败」")
    void credFailureDoesNotBlockReviewAndRowIsCommitted() {
        OrderEntity order = seedOrder("COMPLETED");
        ReviewCommandService withFailingCred = newService(new FailingCredScorePort());

        try (LogCapture logs = new LogCapture(ReviewCommandService.class)) {
            String reviewId = withFailingCred.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                    new TradeReviewBody(5, null, null));
            assertThat(reviewId).startsWith("trev_");
            assertThat(logs.hasMessage("CRED 评分事件上报失败"))
                    .as("上报失败必须记 WARN；实际日志：%s", logs.allMessages())
                    .isTrue();
        }

        assertThat(db.tradeReviewDao().selectByOrderIdAndReviewer(order.getOrderId(), BUYER))
                .as("不回滚互评行").isNotNull();
        assertThat(db.reviewCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("7.1 订单不存在 → 404 + 3006（与详情/写操作同码）")
    void unknownOrderIsRejectedWith3006() {
        assertThatThrownBy(() -> service.review("O-123456789", buyer(), new TradeReviewBody(5, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("7.1 评价内容超 1000 字符 → 400 + 1002（不静默截断）")
    void commentTooLongIsRejectedWith1002() {
        OrderEntity order = seedOrder("COMPLETED");

        assertThatThrownBy(() -> service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                new TradeReviewBody(5, "x".repeat(1001), null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThat(db.reviewCount()).isZero();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderEntity seedOrder(String status) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(770_000L + db.orderCount());
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("seed-review-" + db.orderCount());
        order.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 0));
        db.seed(order, null);
        return order;
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }

    private static OrderActor seller() {
        return new OrderActor(SELLER, "MERCHANT", false);
    }
}