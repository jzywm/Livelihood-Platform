package com.msz.trade.application.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.OrderDetailResultView;
import com.msz.trade.pojo.vo.OrderEventView;
import com.msz.trade.pojo.vo.OrderEventsResultView;
import com.msz.trade.pojo.vo.OrderItemView;
import com.msz.trade.testsupport.InMemoryTradeDb;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 6.1 ~ 6.3 的查询面用例（不连库：内存表替身 + 两个月表目录）。
 *
 * <p><b>覆盖口径</b>：买家只见自己、卖家跨两个月表合并分页、非法 status → 1003、详情三块齐全
 * 且金额为 {@link BigDecimal}、详情他人 403、4 条事件升序、空事件回空数组、无关账户 403。
 * 真库版本（跨月真实月表 + 真 SQL）见 {@code OrderQueryMysqlTest}（{@code TRADE_IT_MYSQL=true} 门控）。</p>
 */
@DisplayName("任务 6.1-6.3：订单列表、详情、时间轴（内存替身）")
class OrderQueryServiceTest {

    private static final long BUYER = 1001L;
    private static final long OTHER_BUYER = 1002L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");

    private static final LocalDateTime OCT_1 = LocalDateTime.of(2026, 10, 1, 9, 0);
    private static final LocalDateTime OCT_2 = LocalDateTime.of(2026, 10, 2, 9, 0);
    private static final LocalDateTime OCT_3 = LocalDateTime.of(2026, 10, 3, 9, 0);
    private static final LocalDateTime NOV_1 = LocalDateTime.of(2026, 11, 1, 9, 0);
    private static final LocalDateTime NOV_2 = LocalDateTime.of(2026, 11, 2, 9, 0);
    private static final LocalDateTime NOV_3 = LocalDateTime.of(2026, 11, 3, 9, 0);

    private InMemoryTradeDb db;
    private OrderQueryService service;
    private long orderIdCursor = 700_000L;
    private long eventIdCursor = 800_000L;

    @BeforeEach
    void setUp() {
        // 两个月表：202610 + 202611（跨月合并用例的前提）
        db = new InMemoryTradeDb(YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        service = new OrderQueryService(db.orderDao(), db.escrowDao(), db.orderEventDao(), db);
    }

    // ------------------------------------------------------------------
    // 6.1 列表
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.1 买家只见自己：其他买家的订单不进列表，total 只算本人")
    void buyerOnlySeesOwnOrders() {
        OrderEntity ownOctober = seed(BUYER, SELLER, "PAID", OCT_1);
        OrderEntity ownNovember = seed(BUYER, SELLER, "SHIPPED", NOV_1);
        seed(OTHER_BUYER, SELLER, "PAID", NOV_2);

        PageResult<OrderItemView> page = service.list(buyerActor(BUYER), null, 1, 20);

        assertThat(page.total()).isEqualTo(2);
        assertThat(page.list()).extracting(OrderItemView::orderId)
                .containsExactly(OrderNumbers.toApi(ownNovember.getOrderId()),
                        OrderNumbers.toApi(ownOctober.getOrderId()));
        assertThat(page.list()).extracting(OrderItemView::counterpartName).containsOnly("卖家2001");
    }

    @Test
    @DisplayName("6.1 卖家跨两个月份表合并分页：total=6、第 1/3/4 页切片与排序正确（created_at DESC, order_id DESC）")
    void sellerMergesTwoMonthTablesWithCorrectPagination() {
        // 202610 三单 + 202611 三单，时间递增 → 期望顺序 NOV_3, NOV_2, NOV_1, OCT_3, OCT_2, OCT_1
        List<OrderEntity> orders = new ArrayList<>();
        orders.add(seed(BUYER, SELLER, "PAID", OCT_1));
        orders.add(seed(BUYER, SELLER, "PAID", OCT_2));
        orders.add(seed(BUYER, SELLER, "PAID", OCT_3));
        orders.add(seed(BUYER, SELLER, "SHIPPED", NOV_1));
        orders.add(seed(BUYER, SELLER, "SHIPPED", NOV_2));
        orders.add(seed(BUYER, SELLER, "SHIPPED", NOV_3));
        seed(BUYER, OTHER, "PAID", NOV_3); // 别的卖家的单不得混入

        PageResult<OrderItemView> first = service.list(merchantActor(SELLER), null, 1, 2);
        assertThat(first.total()).as("total = 各月 count 之和").isEqualTo(6);
        assertThat(first.page()).isEqualTo(1);
        assertThat(first.pageSize()).isEqualTo(2);
        assertThat(first.list()).extracting(OrderItemView::orderId).containsExactly(
                OrderNumbers.toApi(orders.get(5).getOrderId()),
                OrderNumbers.toApi(orders.get(4).getOrderId()));

        PageResult<OrderItemView> third = service.list(merchantActor(SELLER), null, 3, 2);
        assertThat(third.list()).extracting(OrderItemView::orderId).containsExactly(
                OrderNumbers.toApi(orders.get(1).getOrderId()),
                OrderNumbers.toApi(orders.get(0).getOrderId()));

        PageResult<OrderItemView> beyond = service.list(merchantActor(SELLER), null, 4, 2);
        assertThat(beyond.list()).isEmpty();
        assertThat(beyond.total()).isEqualTo(6);
    }

    @Test
    @DisplayName("6.1 status 筛：只回该状态；非法 status → 400 + 1003（不静默忽略）")
    void statusFilterWorksAndIllegalStatusIsRejectedWith1003() {
        seed(BUYER, SELLER, "PAID", OCT_1);
        seed(BUYER, SELLER, "SHIPPED", NOV_1);

        PageResult<OrderItemView> paid = service.list(buyerActor(BUYER), "PAID", 1, 20);
        assertThat(paid.total()).isEqualTo(1);
        assertThat(paid.list()).extracting(OrderItemView::status).containsExactly("PAID");

        for (String bad : List.of("PENDING", "paid", "UNKNOWN")) {
            assertThatThrownBy(() -> service.list(buyerActor(BUYER), bad, 1, 20))
                    .as("status=%s", bad)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.PARAM_RANGE));
        }
    }

    @Test
    @DisplayName("6.1 分页越界按既有约定夹紧：page<1→1、pageSize>100→100、pageSize<1→20")
    void paginationOutOfRangeIsClamped() {
        seed(BUYER, SELLER, "PAID", OCT_1);

        PageResult<OrderItemView> low = service.list(buyerActor(BUYER), null, 0, 0);
        assertThat(low.page()).isEqualTo(1);
        assertThat(low.pageSize()).isEqualTo(20);

        PageResult<OrderItemView> high = service.list(buyerActor(BUYER), null, 1, 1000);
        assertThat(high.pageSize()).isEqualTo(100);
    }

    @Test
    @DisplayName("6.1 列表按角色分流：监管/运营等角色 → 403 + 2002（未定义监管列表口径不放行）")
    void listForRegulatorOrOperatorIsRejectedWith2002() {
        seed(BUYER, SELLER, "PAID", OCT_1);

        for (String role : List.of("REGULATOR", "OPERATOR", "WORKER", "", "consumer")) {
            assertThatThrownBy(() -> service.list(new OrderActor(OTHER, role, true), null, 1, 20))
                    .as("role=%s", role)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        }
    }

    // ------------------------------------------------------------------
    // 6.2 详情
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.2 详情三块齐全：order + escrow + split（status=PENDING、feeAmount=1.29、goodsAmount=127.21、数值型）")
    void detailAggregatesOrderEscrowAndSplitWithNumericAmounts() {
        OrderEntity order = seed(BUYER, SELLER, "PENDING_ACCEPTANCE", NOV_1);

        OrderDetailResultView detail = service.detail(OrderNumbers.toApi(order.getOrderId()), buyerActor(BUYER));

        assertThat(detail.order()).isNotNull();
        assertThat(detail.order().orderId()).isEqualTo(OrderNumbers.toApi(order.getOrderId()));
        assertThat(detail.order().totalAmount()).isInstanceOf(BigDecimal.class);
        assertThat(detail.escrow()).isNotNull();
        assertThat(detail.escrow().escrowId()).startsWith("esc_");
        assertThat(detail.escrow().status()).isEqualTo("FROZEN");
        assertThat(detail.split()).isNotNull();
        assertThat(detail.split().status()).isEqualTo("PENDING");
        assertThat(detail.split().feeAmount()).isInstanceOf(BigDecimal.class);
        assertThat(detail.split().goodsAmount()).isInstanceOf(BigDecimal.class);
        assertThat(detail.split().feeAmount()).isEqualByComparingTo("1.29");
        assertThat(detail.split().goodsAmount()).isEqualByComparingTo("127.21");
        assertThat(detail.split().goodsAmount().add(detail.split().feeAmount()))
                .as("货款 + 服务费 = 订单总额（不丢分）").isEqualByComparingTo(detail.order().totalAmount());
    }

    @Test
    @DisplayName("3.5 收尾 详情仅买家本人：卖家与他人均 403 + 2002，未知订单 3006")
    void detailByNonBuyerIsRejectedWith2002AndUnknownOrderWith3006() {
        OrderEntity order = seed(BUYER, SELLER, "PAID", NOV_1);
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.detail(orderNo, merchantActor(SELLER)))
                .as("卖家也不是详情可见方（Ruling 4）")
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThatThrownBy(() -> service.detail(orderNo, buyerActor(OTHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThatThrownBy(() -> service.detail("O-123456789", buyerActor(BUYER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
    }

    // ------------------------------------------------------------------
    // 6.3 时间轴
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.3 4 条事件按 occurredAt 升序，含 actorRole 与可空 note，status 由 event_type 派生")
    void eventsAreAscendingWithActorRoleAndNullableNote() {
        OrderEntity order = seed(BUYER, SELLER, "COMPLETED", OCT_1);
        // 故意乱序写入：DAO 的 ORDER BY occurred_at 要负责排序
        event(order, "ACCEPTED", "CONSUMER", OCT_1.plusDays(3), null);
        event(order, "SHIPPED", "MERCHANT", OCT_1.plusDays(2), "物流单号 SF1");
        event(order, "CREATED", "CONSUMER", OCT_1, null);
        event(order, "PAID", "CONSUMER", OCT_1.plusDays(1), null);

        OrderEventsResultView result = service.events(OrderNumbers.toApi(order.getOrderId()), buyerActor(BUYER));

        assertThat(result.orderId()).isEqualTo(OrderNumbers.toApi(order.getOrderId()));
        assertThat(result.events()).hasSize(4);
        assertThat(result.events()).extracting(OrderEventView::status).containsExactly(
                "PENDING_PAYMENT", "PAID", "SHIPPED", "COMPLETED");
        List<LocalDateTime> times = result.events().stream().map(OrderEventView::occurredAt).toList();
        for (int i = 1; i < times.size(); i++) {
            assertThat(times.get(i)).as("occurredAt 单调递增").isAfter(times.get(i - 1));
        }
        assertThat(result.events()).extracting(OrderEventView::actorRole)
                .containsExactly("CONSUMER", "CONSUMER", "MERCHANT", "CONSUMER");
        assertThat(result.events().get(0).note()).isNull();
        assertThat(result.events().get(2).note()).contains("SF1");
    }

    @Test
    @DisplayName("6.3 无事件回空数组（不是 404/不是 null），HTTP 层仍是 200")
    void emptyEventsReturnEmptyArray() {
        OrderEntity order = seed(BUYER, SELLER, "PAID", NOV_1);

        OrderEventsResultView result = service.events(OrderNumbers.toApi(order.getOrderId()), buyerActor(BUYER));

        assertThat(result.events()).isNotNull().isEmpty();
    }

    @Test
    @DisplayName("6.3 无关账户 403 + 2002；卖家与监管可读")
    void eventsByUnrelatedAccountIsRejectedWith2002() {
        OrderEntity order = seed(BUYER, SELLER, "PAID", NOV_1);
        event(order, "CREATED", "CONSUMER", NOV_1, null);
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.events(orderNo, buyerActor(OTHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThat(service.events(orderNo, merchantActor(SELLER)).events()).hasSize(1);
        assertThat(service.events(orderNo, new OrderActor(OTHER, "REGULATOR", true)).events()).hasSize(1);
    }

    @Test
    @DisplayName("6.2 split 用订单行 fee_rate（0.0075）：fee=0.96、goods=127.54、scale=2，证明不是恒 0.01")
    void splitUsesOrderRowFeeRateInsteadOfGlobalConfig() {
        OrderEntity order = seed(BUYER, SELLER, "PENDING_ACCEPTANCE", NOV_1, new BigDecimal("0.0075"));

        OrderDetailResultView detail = service.detail(OrderNumbers.toApi(order.getOrderId()), buyerActor(BUYER));

        assertThat(detail.split().feeAmount()).as("128.50 × 0.0075 = 0.96375 → HALF_UP 0.96")
                .isEqualByComparingTo("0.96");
        assertThat(detail.split().goodsAmount()).isEqualByComparingTo("127.54");
        assertThat(detail.split().feeAmount().scale()).as("金额 scale=2").isEqualTo(2);
        assertThat(detail.split().goodsAmount().scale()).isEqualTo(2);
    }

    @Test
    @DisplayName("6.2 详情对 REGULATOR → 403 + 2002（详情仅买家，监管也不放行）")
    void detailByRegulatorIsRejectedWith2002() {
        OrderEntity order = seed(BUYER, SELLER, "PAID", NOV_1);

        assertThatThrownBy(() -> service.detail(OrderNumbers.toApi(order.getOrderId()),
                new OrderActor(OTHER, "REGULATOR", true)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
    }

    @Test
    @DisplayName("6.3 同一 occurred_at 两条事件按 event_id 稳定升序（反向插入：先写大 event_id 的事件）")
    void eventsWithSameOccurredAtAreOrderedByEventId() {
        OrderEntity order = seed(BUYER, SELLER, "PAID", NOV_1);
        LocalDateTime sameTime = NOV_1.plusHours(1);
        // 反向插入：先写大 event_id（PAID=n+2），后写小 event_id（CREATED=n+1），occurred_at 相同。
        // 若实现只按 occurred_at（稳定排序保留插入顺序），返回会是 PAID→CREATED；只有 occurred_at,event_id
        // 才可能得到 CREATED→PAID。
        long smallEventId = eventIdCursor + 1;
        long largeEventId = eventIdCursor + 2;
        // 先写大 event_id 的 PAID，再写小 event_id 的 CREATED（occurred_at 相同）
        eventWithId(order, "PAID", largeEventId, sameTime);
        eventWithId(order, "CREATED", smallEventId, sameTime);
        eventIdCursor = largeEventId;
        assertThat(largeEventId).isGreaterThan(smallEventId);

        OrderEventsResultView result = service.events(OrderNumbers.toApi(order.getOrderId()), buyerActor(BUYER));

        assertThat(result.events()).extracting(OrderEventView::eventId).containsExactly(
                OrderQueryService.EVENT_ID_PREFIX + smallEventId,
                OrderQueryService.EVENT_ID_PREFIX + largeEventId);
        assertThat(result.events()).extracting(OrderEventView::status)
                .containsExactly("PENDING_PAYMENT", "PAID");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderEntity seed(long buyerId, long sellerId, String status, LocalDateTime createdAt) {
        return seed(buyerId, sellerId, status, createdAt, FEE_RATE);
    }

    private OrderEntity seed(long buyerId, long sellerId, String status, LocalDateTime createdAt,
                             BigDecimal feeRate) {
        long orderId = ++orderIdCursor;
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(sellerId);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setBuyerName("买家" + buyerId);
        order.setSellerName("卖家" + sellerId);
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(feeRate);
        order.setStatus(status);
        order.setIdemKey("query-seed-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 500_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("query-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return order;
    }

    /** 按显式 event_id 写入事件（用于构造「大 event_id 先插入」的同 occurred_at 场景）。 */
    private void eventWithId(OrderEntity order, String type, long eventId, LocalDateTime at) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(eventId);
        event.setOrderId(order.getOrderId());
        event.setEventType(type);
        event.setActorRole("CONSUMER");
        event.setActorId(order.getBuyerId());
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        db.appendEvent(event);
    }

    private void event(OrderEntity order, String type, String role, LocalDateTime at, String note) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(++eventIdCursor);
        event.setOrderId(order.getOrderId());
        event.setEventType(type);
        event.setActorRole(role);
        event.setActorId("CONSUMER".equals(role) ? order.getBuyerId() : order.getSellerId());
        event.setNote(note);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        db.appendEvent(event);
    }

    private static OrderActor buyerActor(long userId) {
        return new OrderActor(userId, "CONSUMER", false);
    }

    private static OrderActor merchantActor(long userId) {
        return new OrderActor(userId, "MERCHANT", false);
    }

    private static void assertCode(Throwable error, int expectedCode) {
        assertThat(error).isInstanceOf(TradeBusinessException.class);
        assertThat(((TradeBusinessException) error).code()).isEqualTo(expectedCode);
    }
}