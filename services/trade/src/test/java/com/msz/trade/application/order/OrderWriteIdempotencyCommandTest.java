package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.1 / 4.2 验收：取消 / 验收 / 互评的 {@code Idempotency-Key}（design D6 / Ruling G12）。
 *
 * <p><b>作用域</b>：{@code orderId + operation}——同一订单的 cancel 与 accept 即使复用同一把
 * 客户端键也互不干扰。幂等记录存储是 {@link InMemoryIdempotencyStore}，其语义（抢占 / 回填 /
 * 回放 / 释放）与生产实现 {@code repository/JdbcWriteIdempotencyStore} 逐条一致；
 * <b>无 Redis 参与</b>，「同键重放返回首次结果」在无 Redis 环境同样成立。</p>
 *
 * <p><b>无副作用断言</b>：重放验收后时间轴只多一条事件、托管只释放一次；重放互评后该方评价行
 * 仍为 1 条、CRED 只上报一次（任务 4.2 的「连跑 5 次计数恒定」）。</p>
 */
@DisplayName("任务 4.1/4.2：写操作幂等键（orderId + operation）与重放无副作用")
class OrderWriteIdempotencyCommandTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String KEY = "client-key-1";

    private InMemoryTradeDb db;
    private InMemoryIdempotencyStore store;
    private RecordingStockBackfillPort backfill;
    private RecordingCredScorePort cred;
    private SequenceIdGenerator idGenerator;
    private OrderCommandService service;
    private ReviewCommandService reviewService;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        store = new InMemoryIdempotencyStore();
        backfill = new RecordingStockBackfillPort();
        cred = new RecordingCredScorePort();
        idGenerator = new SequenceIdGenerator();
        OrderWriteIdempotency writeIdempotency = new OrderWriteIdempotency(store);
        service = new OrderCommandService(
                db.orderDao(), db.orderEventDao(), prodPort(), new FailingDeliveryPort(), new FailingSplitPort(),
                new RecordingProfileEventPort(), FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                new FakeOrderIdempotencyGuard(), db, idGenerator, new HashChainService(),
                new StubSellerAccountPort().bind("s_" + SELLER, SELLER),
                new StockBackfillOutlet(backfill), writeIdempotency, FEE_RATE);
        reviewService = new ReviewCommandService(db.orderDao(), db, db.tradeReviewDao(), cred,
                idGenerator, writeIdempotency);
    }

    // ------------------------------------------------------------------
    // 4.1 缺键
    // ------------------------------------------------------------------

    @Test
    @DisplayName("4.1 缺 Idempotency-Key：取消 / 验收 / 互评各 400 + 1001，且状态与数据不变")
    void missingKeyIsRejectedWith1001ForAllThreeWrites() {
        String orderNo = newOrderNo("miss-key");
        assertThatThrownBy(() -> service.cancel(orderNo, buyer(), null))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_MISSING));

        OrderEntity accepting = seed("PENDING_ACCEPTANCE");
        String acceptingNo = OrderNumbers.toApi(accepting.getOrderId());
        assertThatThrownBy(() -> service.accept(acceptingNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null), " "))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_MISSING));

        OrderEntity completed = seed("COMPLETED");
        String completedNo = OrderNumbers.toApi(completed.getOrderId());
        assertThatThrownBy(() -> reviewService.review(completedNo, buyer(),
                new TradeReviewBody(5, "好评", null), ""))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_MISSING));

        assertThat(db.selectOrder(OrderNumbers.parse(orderNo)).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectOrder(accepting.getOrderId()).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
        assertThat(db.reviewCount()).isZero();
        assertThat(backfill.callCount()).isZero();
    }

    // ------------------------------------------------------------------
    // 4.1 / 4.2 同键重放返回首次结果且无副作用
    // ------------------------------------------------------------------

    @Test
    @DisplayName("4.1 取消同键重放 → 两次都返回同一 CLOSED 视图；只写一条 CANCELLED 事件、回补只一次")
    void cancelReplayReturnsFirstResultWithoutSecondSideEffect() {
        String orderNo = newOrderNo("cancel-replay");
        long orderId = OrderNumbers.parse(orderNo);

        OrderView first = service.cancel(orderNo, buyer(), KEY);
        OrderView replay = service.cancel(orderNo, buyer(), KEY);

        assertThat(replay).as("同键重放返回首次结果（同一响应体）").isEqualTo(first);
        assertThat(first.status()).isEqualTo("CLOSED");
        assertThat(db.eventsOf(orderId)).filteredOn(e -> "CANCELLED".equals(e.getEventType())).hasSize(1);
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
        assertThat(backfill.callCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("4.2 验收同键连跑 5 次 → 结果恒定；时间轴只多一条事件、托管只变更一次")
    void acceptReplayFiveTimesKeepsSingleEventAndSingleEscrowChange() {
        OrderEntity order = seed("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        AcceptResultView first = service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null), KEY);
        for (int i = 0; i < 4; i++) {
            AcceptResultView replay = service.accept(orderNo, mfaBuyer(),
                    new AcceptBody("ACCEPTED", null, null), KEY);
            assertThat(replay).isEqualTo(first);
        }

        assertThat(first.status()).isEqualTo("COMPLETED");
        assertThat(db.eventsOf(order.getOrderId()))
                .as("重放不得多写事件").filteredOn(e -> "ACCEPTED".equals(e.getEventType())).hasSize(1);
        assertThat(db.eventsOf(order.getOrderId())).hasSize(1);
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("RELEASED");
        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("COMPLETED");
    }

    @Test
    @DisplayName("4.2 互评同键连跑 5 次 → 同一 reviewId、该方评价行仍 1 条、CRED 只上报一次")
    void reviewReplayFiveTimesKeepsSingleReviewRow() {
        OrderEntity order = seed("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        String first = reviewService.review(orderNo, buyer(), new TradeReviewBody(5, "好评", null), KEY);
        for (int i = 0; i < 4; i++) {
            assertThat(reviewService.review(orderNo, buyer(), new TradeReviewBody(5, "好评", null), KEY))
                    .isEqualTo(first);
        }

        assertThat(first).startsWith(ReviewCommandService.REVIEW_ID_PREFIX);
        assertThat(db.reviewCount()).as("该方评价行仍为 1 条").isEqualTo(1);
        assertThat(cred.commands()).as("重放不得重复上报 CRED").hasSize(1);
    }

    @Test
    @DisplayName("4.1 不同键重复取消仍按状态机 422 + 3007（幂等只认同一把键）")
    void differentKeyStillHitsStateMachine() {
        String orderNo = newOrderNo("cancel-different-key");
        service.cancel(orderNo, buyer(), KEY);

        assertThatThrownBy(() -> service.cancel(orderNo, buyer(), "another-key"))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
    }

    @Test
    @DisplayName("4.1 作用域含 orderId + operation：同一把键用于两笔单（取消 / 验收）互不干扰")
    void sameKeyOnDifferentOrderAndOperationDoesNotCollide() {
        String cancelNo = newOrderNo("scope-cancel");
        OrderEntity accepting = seed("PENDING_ACCEPTANCE");
        String acceptNo = OrderNumbers.toApi(accepting.getOrderId());

        assertThat(service.cancel(cancelNo, buyer(), KEY).status()).isEqualTo("CLOSED");
        assertThat(service.accept(acceptNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null), KEY).status())
                .isEqualTo("COMPLETED");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private String newOrderNo(String idemKey) {
        return service.create(BUYER, idemKey,
                new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                        "河北省石家庄市裕华区 XX 路 88 号", null, null)).orderId();
    }

    private OrderEntity seed(String status) {
        long orderId = 900_000L + db.orderCount();
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(FEE_RATE);
        order.setStatus(status);
        order.setIdemKey("seed-" + idemKeySuffix(orderId));
        order.setReceiverName("李四");
        order.setReceiverPhone("13800138000");
        order.setReceiverAddress("河北省石家庄市裕华区 XX 路 88 号");
        order.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 0));
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 700_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("seed-hash");
        escrow.setCreatedAt(order.getCreatedAt());
        db.seed(order, escrow);
        return order;
    }

    private static String idemKeySuffix(long orderId) {
        return Long.toString(orderId);
    }

    private static ProdItemInfo prod() {
        return new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"),
                "s_" + SELLER, "LISTED", "农资");
    }

    private static StubProdItemPort prodPort() {
        return new StubProdItemPort().put(prod());
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", false);
    }

    private static OrderActor mfaBuyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }
}