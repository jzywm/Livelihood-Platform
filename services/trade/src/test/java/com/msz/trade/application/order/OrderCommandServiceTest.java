package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.ShipBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.pojo.vo.PayView;
import com.msz.trade.pojo.vo.ShipView;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSupplierPickupPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 ~ 3.3 / 3.5 的应用层用例（不连库、不连 Redis：内存表 + 端口替身）。
 *
 * <p><b>覆盖口径</b>：每条用例的名字直接对应 tasks.md / spec 的验收点——缺幂等键 1001、
 * 同键重放 3008 且订单数 1、同键不同商品 3008、首次支付、重复支付 paidAt 不变、SHIPPED 支付 3007、
 * 取消/发货四条非法流转 3007 且状态不变、他人支付/买家发货 2002。条件更新的并发正确性见
 * {@code OrderConcurrencyUnitTest}。</p>
 */
@DisplayName("任务 3.1-3.3 / 3.5：下单、支付、取消、发货（内存替身）")
class OrderCommandServiceTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final String ITEM_ID_2 = "item_20260901002";

    private InMemoryTradeDb db;
    private StubProdItemPort prod;
    private RecordingProfileEventPort profile;
    private RecordingDeliveryPort delivery;
    private RecordingSplitPort split;
    private FakeOrderIdempotencyGuard guard;
    private SequenceIdGenerator idGenerator;
    private StubSellerAccountPort sellerAccounts;
    private RecordingStockBackfillPort stockBackfill;
    private StockBackfillOutlet backfillOutlet;
    private InMemoryIdempotencyStore idempotencyStore;
    private OrderWriteIdempotency writeIdempotency;
    private OrderCommandService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        prod = new StubProdItemPort()
                .put(item(ITEM_ID, ITEM_NAME, "128.50"))
                .put(item(ITEM_ID_2, "复合肥（40kg/袋）", "99.90"));
        profile = new RecordingProfileEventPort();
        delivery = new RecordingDeliveryPort();
        split = new RecordingSplitPort();
        guard = new FakeOrderIdempotencyGuard();
        // 7.2：卖家账户由 PROD supplier_binding 权威解析，测试里预置 s_2001 → 2001
        sellerAccounts = new StubSellerAccountPort().bind("s_" + SELLER, SELLER);
        stockBackfill = new RecordingStockBackfillPort();
        backfillOutlet = new StockBackfillOutlet(stockBackfill);
        idempotencyStore = new InMemoryIdempotencyStore();
        writeIdempotency = new OrderWriteIdempotency(idempotencyStore);
        // 同一个内存库内必须共用号源：两个 service 各自从 1001 起号会撞主键（真库同样会）
        idGenerator = new SequenceIdGenerator();
        service = serviceWith(guard);
    }

    private OrderCommandService serviceWith(OrderIdempotencyGuard effectiveGuard) {
        return new OrderCommandService(
                db.orderDao(), db.orderEventDao(), prod, delivery, split, profile,
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                effectiveGuard, db, idGenerator, new HashChainService(),
                sellerAccounts, backfillOutlet, writeIdempotency, FEE_RATE);
    }

    private static ProdItemInfo item(String itemId, String name, String price) {
        return new ProdItemInfo(itemId, name, new BigDecimal(price), "s_" + SELLER, "LISTED", "农资");
    }

    // ------------------------------------------------------------------
    // 3.1 下单
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.1 缺 Idempotency-Key → 400 + 1001，且不写任何订单行")
    void createWithoutIdempotencyKeyIsRejectedWith1001AndWritesNoOrder() {
        assertThatThrownBy(() -> service.create(BUYER, null, body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.PARAM_MISSING));
        assertThatThrownBy(() -> service.create(BUYER, "   ", body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.PARAM_MISSING));
        assertThat(db.orderCount()).isZero();
        assertThat(db.escrowCount()).isZero();
        assertThat(guard.claimedCount()).as("参数校验失败不占用幂等槽位").isZero();
    }

    @Test
    @DisplayName("3.1 下单成功：PENDING_PAYMENT + 托管 FROZEN、总额=起售价×数量（128.50×2=257.00）、"
            + "费率 0.01、写首条 CREATED 事件、调用配送与 PROFILE 出口")
    void createSuccessFreezesEscrowAndWritesCreatedEvent() {
        OrderSubmitView view = service.create(BUYER, "idem-create-1", body(ITEM_ID, 2));

        assertThat(view.orderId()).startsWith("O-");
        assertThat(view.escrowStatus()).isEqualTo("FROZEN");

        long orderId = OrderNumbers.parse(view.orderId());
        OrderEntity order = db.selectOrder(orderId);
        assertThat(order).isNotNull();
        assertThat(order.getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(order.getBuyerId()).isEqualTo(BUYER);
        assertThat(order.getSellerId()).as("PROD 供应商号 s_2001 的账户号").isEqualTo(SELLER);
        assertThat(order.getItemId()).isEqualTo(ITEM_ID);
        assertThat(order.getItemName()).isEqualTo(ITEM_NAME);
        assertThat(order.getQty()).isEqualTo(2);
        assertThat(order.getTotalAmount()).as("BigDecimal 精确两位小数，禁止 double 中转")
                .isEqualByComparingTo("257.00");
        assertThat(order.getTotalAmount().scale()).isEqualTo(2);
        assertThat(order.getFeeRate()).as("费率落在 0.5%~1% 区间且取配置常量").isEqualByComparingTo("0.01");

        EscrowEntity escrow = db.selectEscrow(orderId);
        assertThat(escrow).as("下单即 1:1 建托管（Ruling 6）").isNotNull();
        assertThat(escrow.getStatus()).isEqualTo("FROZEN");
        assertThat(escrow.getAmount()).isEqualByComparingTo(order.getTotalAmount());
        assertThat(escrow.getBuyerId()).isEqualTo(BUYER);
        assertThat(escrow.getHash()).as("存证哈希 NOT NULL 且非空").isNotBlank();

        List<OrderEventEntity> events = db.eventsOf(orderId);
        assertThat(events).hasSize(1);
        assertThat(events.get(0).getEventType()).isEqualTo("CREATED");
        assertThat(events.get(0).getActorRole()).as("买家动作 = ACC 六方角色的 CONSUMER").isEqualTo("CONSUMER");
        assertThat(events.get(0).getActorId()).isEqualTo(BUYER);

        // design D3：普通下单（未携带 receiverLng/receiverLat）不建配送单——不调用端口、不写配送单号
        assertThat(delivery.commands()).as("缺收货坐标 → 不调用 DELIVERY 建单").isEmpty();
        assertThat(db.selectOrder(orderId).getDeliveryOrderId()).isNull();

        assertThat(profile.commands()).hasSize(1);
        ProfileEventCommand created = profile.commands().get(0);
        assertThat(created.eventType()).isEqualTo(OrderCommandService.PROFILE_ORDER_CREATED);
        assertThat(created.userId()).isEqualTo(Long.toString(BUYER));
        assertThat(created.topicKey()).as("topicKey 取 PROD 品类").isEqualTo("农资");
        assertThat(created.objectId()).isEqualTo(ITEM_ID);
        assertThat(created.bizId()).endsWith(":" + OrderCommandService.PROFILE_ORDER_CREATED);
    }

    @Test
    @DisplayName("3.1 同键重放（Redis 层）→ 409 + 3008，订单数仍为 1、托管只冻结一次")
    void sameKeyReplayIsRejectedWith3008AndOrderCountStaysOne() {
        service.create(BUYER, "idem-replay", body(ITEM_ID, 1));

        assertThatThrownBy(() -> service.create(BUYER, "idem-replay", body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.escrowCount()).isEqualTo(1);
        assertThat(guard.claimedCount()).as("幂等冲突时槽位保留（后续重放直接被挡）").isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 同键重放（Redis 不可用降级，只靠 uk_idem）→ 409 + 3008，订单数仍为 1")
    void sameKeyReplayWithRedisDownIsRejectedByUkIdemWith3008() {
        OrderCommandService dbLayer = serviceWith(new FakeOrderIdempotencyGuard(true));
        dbLayer.create(BUYER, "idem-failopen", body(ITEM_ID, 1));

        assertThatThrownBy(() -> dbLayer.create(BUYER, "idem-failopen", body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.IDEMPOTENCY_CONFLICT));
        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.escrowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 同键不同商品 → 409 + 3008，原订单不被覆盖")
    void sameKeyDifferentItemIsRejectedWith3008AndOriginalOrderKept() {
        OrderCommandService dbLayer = serviceWith(new FakeOrderIdempotencyGuard(true));
        OrderSubmitView first = dbLayer.create(BUYER, "idem-different-item", body(ITEM_ID, 1));

        assertThatThrownBy(() -> dbLayer.create(BUYER, "idem-different-item", body(ITEM_ID_2, 3)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        OrderEntity original = db.selectOrder(OrderNumbers.parse(first.orderId()));
        assertThat(original.getItemId()).isEqualTo(ITEM_ID);
        assertThat(original.getQty()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 不同买家可用同名幂等键（键分区含 buyerId，不会互相 409）")
    void sameKeyForDifferentBuyersIsNotAConflict() {
        service.create(BUYER, "shared-key", body(ITEM_ID, 1));
        service.create(BUYER + 1, "shared-key", body(ITEM_ID, 1));
        assertThat(db.orderCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("3.1 商品不存在 → 3006，且不落订单、释放幂等槽位")
    void createWithUnknownItemIsRejectedWith3006AndReleasesSlot() {
        assertThatThrownBy(() -> service.create(BUYER, "idem-missing-item", body("item_nope", 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
        assertThat(db.orderCount()).isZero();
        assertThat(guard.claimedCount()).as("非幂等冲突的失败释放槽位，允许重试").isZero();
    }

    // ------------------------------------------------------------------
    // 3.2 支付
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.2 首次支付：PENDING_PAYMENT → PAID，返回 simulated=true 与 paidAt，写 PAID 事件")
    void payFirstTimeMovesOrderToPaidAndReturnsSimulatedTrue() {
        String orderNo = service.create(BUYER, "idem-pay-1", body(ITEM_ID, 1)).orderId();

        PayView view = service.pay(orderNo, buyer());

        assertThat(view.orderId()).isEqualTo(orderNo);
        assertThat(view.status()).isEqualTo("PAID");
        assertThat(view.simulated()).as("模拟支付固定 true").isTrue();
        assertThat(view.paidAt()).isNotNull();
        assertThat(db.selectOrder(OrderNumbers.parse(orderNo)).getStatus()).isEqualTo("PAID");
        assertThat(db.selectEscrow(OrderNumbers.parse(orderNo)).getStatus())
                .as("支付不改托管金额/状态（仍 FROZEN）").isEqualTo("FROZEN");
        assertThat(db.firstEvent(OrderNumbers.parse(orderNo), "PAID")).isNotNull();
        assertThat(profile.commands())
                .extracting(ProfileEventCommand::eventType)
                .contains(OrderCommandService.PROFILE_ORDER_PAID);
    }

    @Test
    @DisplayName("3.2 重复支付幂等：返回与首次相同的 paidAt，事件不新增、时间不被改写")
    void payAgainReturnsSamePaidAtAndDoesNotRewriteIt() {
        String orderNo = service.create(BUYER, "idem-pay-2", body(ITEM_ID, 1)).orderId();
        PayView first = service.pay(orderNo, buyer());

        PayView second = service.pay(orderNo, buyer());

        assertThat(second.paidAt()).isEqualTo(first.paidAt());
        assertThat(second.status()).isEqualTo("PAID");
        long orderId = OrderNumbers.parse(orderNo);
        assertThat(db.eventsOf(orderId)).filteredOn(e -> "PAID".equals(e.getEventType())).hasSize(1);
        assertThat(db.selectEscrow(orderId).getStatus()).as("重复支付后托管仍为 FROZEN").isEqualTo("FROZEN");
    }

    @Test
    @DisplayName("3.2 SHIPPED 订单支付 → 422 + 3007，状态不变")
    void payShippedOrderIsRejectedWith3007AndStatusUnchanged() {
        OrderEntity order = seedOrder("SHIPPED");
        assertThatThrownBy(() -> service.pay(OrderNumbers.toApi(order.getOrderId()), buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("SHIPPED");
    }

    @Test
    @DisplayName("3.5 他人支付 → 403 + 2002，且不产生任何状态/事件变更（响应不含业务字段）")
    void payByOtherUserIsRejectedWith2002AndNothingChanges() {
        String orderNo = service.create(BUYER, "idem-pay-other", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.pay(orderNo, new OrderActor(OTHER, "CONSUMER", false)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.firstEvent(orderId, "PAID")).isNull();
    }

    @Test
    @DisplayName("3.5 他人取消 → 403 + 2002，订单状态不变")
    void cancelByOtherUserIsRejectedWith2002AndStatusUnchanged() {
        String orderNo = service.create(BUYER, "idem-cancel-other", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.cancel(orderNo, new OrderActor(OTHER, "CONSUMER", false)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
    }

    @Test
    @DisplayName("支付/取消/发货对不存在的订单 → 3006（404）")
    void unknownOrderIsRejectedWith3006() {
        assertThatThrownBy(() -> service.pay("O-123456789", buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
        assertThatThrownBy(() -> service.cancel("O-123456789", buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
        assertThatThrownBy(() -> service.ship("O-123456789", seller(), new ShipBody(null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
    }

    // ------------------------------------------------------------------
    // 3.3 取消 / 发货：四条非法流转
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.3 取消成功：CLOSED + 托管 REFUNDED，响应无库存字段，回补出口恰好触发一次")
    void cancelSucceedsClosesOrderRefundsEscrowAndTriggersBackfillOnce() {
        String orderNo = service.create(BUYER, "idem-cancel-ok", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        OrderView view = service.cancel(orderNo, buyer());

        assertThat(view.status()).isEqualTo("CLOSED");
        assertThat(view.totalAmount()).isEqualByComparingTo("128.50");
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");
        assertThat(db.selectEscrow(orderId).getStatus()).as("取消释放托管（er.md §6.2 既有枚举值）")
                .isEqualTo("REFUNDED");
        assertThat(db.firstEvent(orderId, "CANCELLED")).isNotNull();
        assertThat(stockBackfill.callCount()).as("取消只触发一次回补出口（6.1）").isEqualTo(1);
        assertThat(stockBackfill.commands().get(0).trigger()).isEqualTo(StockBackfillOutlet.TRIGGER_CANCEL);
    }

    @Test
    @DisplayName("3.3 非法流转 1/4：已支付订单取消 → 422 + 3007，订单与托管状态均不变")
    void cancelPaidOrderIsRejectedWith3007AndStatusUnchanged() {
        String orderNo = service.create(BUYER, "idem-cancel-paid", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer());
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.cancel(orderNo, buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PAID");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
        assertThat(db.firstEvent(orderId, "CANCELLED")).isNull();
    }

    @Test
    @DisplayName("3.3 非法流转 2/4：重复取消（已 CLOSED）→ 422 + 3007，状态仍 CLOSED")
    void repeatCancelOnClosedOrderIsRejectedWith3007AndStatusStaysClosed() {
        String orderNo = service.create(BUYER, "idem-cancel-twice", body(ITEM_ID, 1)).orderId();
        service.cancel(orderNo, buyer());

        assertThatThrownBy(() -> service.cancel(orderNo, buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        long orderId = OrderNumbers.parse(orderNo);
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
    }

    @Test
    @DisplayName("3.3 非法流转 3/4：未支付订单发货 → 422 + 3007，状态不变且不写 SHIPPED 事件")
    void shipPendingPaymentOrderIsRejectedWith3007AndStatusUnchanged() {
        String orderNo = service.create(BUYER, "idem-ship-pending", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.ship(orderNo, seller(), new ShipBody(null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectOrder(orderId).getShippedAt()).isNull();
        assertThat(db.firstEvent(orderId, "SHIPPED")).isNull();
    }

    @Test
    @DisplayName("3.3 非法流转 4/4：重复发货（已 SHIPPED）→ 422 + 3007，shipped_at 不被改写")
    void repeatShipOnShippedOrderIsRejectedWith3007AndShippedAtUnchanged() {
        String orderNo = service.create(BUYER, "idem-ship-twice", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer());
        ShipView first = service.ship(orderNo, seller(), new ShipBody("SF123", "顺丰"));
        LocalDateTime firstShippedAt = db.selectOrder(OrderNumbers.parse(orderNo)).getShippedAt();

        assertThatThrownBy(() -> service.ship(orderNo, seller(), new ShipBody("SF999", "顺丰")))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        OrderEntity stored = db.selectOrder(OrderNumbers.parse(orderNo));
        assertThat(stored.getStatus()).isEqualTo("SHIPPED");
        assertThat(stored.getShippedAt()).as("条件更新 0 行 → 不改写任何列").isEqualTo(firstShippedAt);
        assertThat(first.shippedAt()).isEqualTo(firstShippedAt);
        assertThat(db.eventsOf(stored.getOrderId()))
                .filteredOn(e -> "SHIPPED".equals(e.getEventType())).hasSize(1);
    }

    @Test
    @DisplayName("3.3 发货成功：PAID → SHIPPED，写 shipped_at 与 MERCHANT 事件（带物流备注）")
    void shipPaidOrderMovesToShippedAndWritesMerchantEvent() {
        String orderNo = service.create(BUYER, "idem-ship-ok", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer());

        ShipView view = service.ship(orderNo, seller(), new ShipBody("SF1234567890", "顺丰"));

        assertThat(view.status()).isEqualTo("SHIPPED");
        assertThat(view.shippedAt()).isNotNull();
        long orderId = OrderNumbers.parse(orderNo);
        assertThat(db.selectOrder(orderId).getShippedAt()).isEqualTo(view.shippedAt());
        OrderEventEntity shipped = db.firstEvent(orderId, "SHIPPED");
        assertThat(shipped.getActorRole()).isEqualTo("MERCHANT");
        assertThat(shipped.getNote()).contains("SF1234567890");
    }

    @Test
    @DisplayName("3.5 买家对本人订单发货 → 403 + 2002，状态不变（不是 3007）")
    void shipByBuyerIsRejectedWith2002AndStatusUnchanged() {
        String orderNo = service.create(BUYER, "idem-ship-buyer", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.ship(orderNo, buyer(), new ShipBody(null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.firstEvent(orderId, "SHIPPED")).isNull();
    }

    @Test
    @DisplayName("3.5 卖家取消买家订单 → 403 + 2002（取消仅买家本人）")
    void cancelBySellerIsRejectedWith2002() {
        String orderNo = service.create(BUYER, "idem-cancel-seller", body(ITEM_ID, 1)).orderId();
        assertThatThrownBy(() -> service.cancel(orderNo, seller()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThat(db.selectOrder(OrderNumbers.parse(orderNo)).getStatus()).isEqualTo("PENDING_PAYMENT");
    }

    // ------------------------------------------------------------------
    // 3.4 / Ruling 2：月表定位（多月份目录）
    // ------------------------------------------------------------------

    @Test
    @DisplayName("Ruling 2：订单落在次月表时仍能按月表目录定位（逐月点查，不依赖 ID 内嵌时间戳）")
    void locatesOrderAcrossMonthTables() {
        InMemoryTradeDb twoMonths = new InMemoryTradeDb(YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        OrderCommandService multiMonth = new OrderCommandService(
                twoMonths.orderDao(), twoMonths.orderEventDao(), prod, delivery, split,
                profile, FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                guard, twoMonths, idGenerator, new HashChainService(),
                sellerAccounts, backfillOutlet, writeIdempotency, FEE_RATE);
        OrderEntity earlierMonth = seed(twoMonths, "PENDING_PAYMENT",
                LocalDateTime.of(2026, 10, 5, 8, 0));

        PayView view = multiMonth.pay(OrderNumbers.toApi(earlierMonth.getOrderId()), buyer());

        assertThat(view.status()).isEqualTo("PAID");
        assertThat(twoMonths.selectOrder(earlierMonth.getOrderId()).getStatus()).isEqualTo("PAID");
    }

    // ------------------------------------------------------------------
    // 父验收收口（GAP1/2/4/5/6/7）
    // ------------------------------------------------------------------

    @Test
    @DisplayName("GAP2 非在售商品（DELISTED）→ 422 + 3007，不落单、释放幂等槽位")
    void createWithNonListedItemIsRejectedWith3007() {
        prod.put(new ProdItemInfo("item_off_shelf", "已下架商品", new BigDecimal("9.90"),
                "s_" + SELLER, "DELISTED", "农资"));

        assertThatThrownBy(() -> service.create(BUYER, "idem-off-shelf", body("item_off_shelf", 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.orderCount()).isZero();
        assertThat(guard.claimedCount()).as("非幂等冲突的失败释放槽位").isZero();
    }

    @Test
    @DisplayName("GAP6 Idempotency-Key 超过 64 字符 → 400 + 1002，不落单")
    void idempotencyKeyTooLongIsRejectedWith1002() {
        String tooLong = "k".repeat(65);

        assertThatThrownBy(() -> service.create(BUYER, tooLong, body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.PARAM_FORMAT));

        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("GAP6 非法订单号（缺 O- 前缀 / 非数字）→ 404 + 3006（不是 400/500）")
    void malformedOrderIdIsRejectedWith3006() {
        for (String bad : List.of("abc", "P-123", "O-abc", "O-", "")) {
            assertThatThrownBy(() -> service.pay(bad, buyer()))
                    .as("pay orderId=%s", bad)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
            assertThatThrownBy(() -> service.cancel(bad, buyer()))
                    .as("cancel orderId=%s", bad)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
            assertThatThrownBy(() -> service.ship(bad, seller(), new ShipBody(null, null)))
                    .as("ship orderId=%s", bad)
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.OBJECT_NOT_FOUND));
        }
    }

    @Test
    @DisplayName("GAP1 同键仅 qty 不同 → 409 + 3008（DB uk_idem 层），原单数量不被覆盖")
    void sameKeyWithOnlyQtyChangedIsRejectedWith3008() {
        OrderCommandService dbLayer = serviceWith(new FakeOrderIdempotencyGuard(true));
        OrderSubmitView first = dbLayer.create(BUYER, "idem-qty", body(ITEM_ID, 1));

        assertThatThrownBy(() -> dbLayer.create(BUYER, "idem-qty", body(ITEM_ID, 9)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectOrder(OrderNumbers.parse(first.orderId())).getQty()).isEqualTo(1);
    }

    @Test
    @DisplayName("GAP5 已 PAID 但缺 PAID 事件：paidAt 回退 order.created_at（确定性、两次一致、不用当前时刻）")
    void payFallsBackToOrderCreatedAtWhenPaidEventMissing() {
        OrderEntity order = seedOrder("PAID");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        PayView first = service.pay(orderNo, buyer());
        PayView second = service.pay(orderNo, buyer());

        assertThat(first.paidAt()).as("回退值必须是订单创建时刻，且不改写").isEqualTo(order.getCreatedAt());
        assertThat(second.paidAt()).isEqualTo(first.paidAt());
        assertThat(db.firstEvent(order.getOrderId(), "PAID")).as("不得因回退补写事件").isNull();
    }

    @Test
    @DisplayName("GAP6 取消后再支付 → 422 + 3007，订单仍 CLOSED")
    void payAfterCancelIsRejectedWith3007() {
        String orderNo = service.create(BUYER, "idem-cancel-then-pay", body(ITEM_ID, 1)).orderId();
        service.cancel(orderNo, buyer());

        assertThatThrownBy(() -> service.pay(orderNo, buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(db.selectOrder(OrderNumbers.parse(orderNo)).getStatus()).isEqualTo("CLOSED");
    }

    @Test
    @DisplayName("GAP4 取消时托管更新失败 → 整笔回滚：订单仍 PENDING_PAYMENT、托管仍 FROZEN、无 CANCELLED 事件")
    void escrowFailureDuringCancelRollsBackOrderStatus() {
        String orderNo = service.create(BUYER, "idem-cancel-rollback", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);
        db.failNextEscrowUpdate();

        assertThatThrownBy(() -> service.cancel(orderNo, buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.INTERNAL_ERROR));

        assertThat(db.selectOrder(orderId).getStatus())
                .as("不允许出现「订单已关、托管未释放」的脏态").isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
        assertThat(db.firstEvent(orderId, "CANCELLED")).isNull();
    }

    // ------------------------------------------------------------------
    // 4.1 / 4.2 到货验收（Ruling 1 / 2 / 3 / 8）
    // ------------------------------------------------------------------

    @Test
    @DisplayName("4.1 带 MFA 验收通过：COMPLETED + 托管 RELEASED + SplitPort 调用（1.29/127.21）+ ACCEPTED 事件")
    void acceptWithMfaCompletesOrderReleasesEscrowAndCallsSplit() {
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        AcceptResultView view = service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, "包装完好"));

        assertThat(view.orderId()).isEqualTo(orderNo);
        assertThat(view.status()).isEqualTo("COMPLETED");
        assertThat(view.action()).isEqualTo("RELEASE");
        OrderEntity stored = db.selectOrder(order.getOrderId());
        assertThat(stored.getStatus()).isEqualTo("COMPLETED");
        assertThat(stored.getAcceptedAt()).as("验收动作写 accepted_at（er.md §6.1）").isNotNull();
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("RELEASED");
        assertThat(split.commands()).as("验收通过必须调用分账出口（任务 4.1）").hasSize(1);
        assertThat(split.commands().get(0).orderId()).isEqualTo(orderNo);
        assertThat(split.commands().get(0).feeAmount()).as("128.50 × 0.01 = 1.285 → HALF_UP 1.29")
                .isEqualByComparingTo("1.29");
        assertThat(split.commands().get(0).goodsAmount()).as("128.50 − 1.29 = 127.21")
                .isEqualByComparingTo("127.21");
        OrderEventEntity accepted = db.firstEvent(order.getOrderId(), "ACCEPTED");
        assertThat(accepted).isNotNull();
        assertThat(accepted.getActorRole()).isEqualTo("CONSUMER");
        assertThat(accepted.getNote()).contains("包装完好");
        assertThat(profile.commands())
                .extracting(ProfileEventCommand::eventType)
                .contains(OrderCommandService.PROFILE_ORDER_ACCEPTED);
    }

    @Test
    @DisplayName("4.1 无 MFA 被拦：403 + 2003，订单/托管/事件/分账全部不变")
    void acceptWithoutMfaIsRejectedWith2003AndNothingChanges() {
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.accept(orderNo, buyer(), new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.MFA_REQUIRED));

        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
        assertThat(db.selectOrder(order.getOrderId()).getAcceptedAt()).isNull();
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("FROZEN");
        assertThat(db.eventsOf(order.getOrderId())).isEmpty();
        assertThat(split.commands()).isEmpty();
    }

    @Test
    @DisplayName("4.1 先校验身份再校验 MFA：他人无论有无 MFA 都是 403 + 2002（拿不到 2003）")
    void acceptByOtherUserIsRejectedWith2002BeforeMfa() {
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.accept(orderNo,
                new OrderActor(OTHER, "CONSUMER", true), new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThatThrownBy(() -> service.accept(orderNo,
                new OrderActor(OTHER, "CONSUMER", false), new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.FORBIDDEN));
        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
    }

    @Test
    @DisplayName("4.2 拒绝验收（PARTIAL_REJECT / FULL_REJECT）→ REFUNDING，托管仍 FROZEN、不调分账、写 REJECTED")
    void rejectBranchesStopAtRefundingAndKeepEscrowFrozen() {
        for (String reject : List.of("PARTIAL_REJECT", "FULL_REJECT")) {
            OrderEntity order = seedOrder("PENDING_ACCEPTANCE");
            String orderNo = OrderNumbers.toApi(order.getOrderId());

            AcceptResultView view = service.accept(orderNo, mfaBuyer(), new AcceptBody(reject, null, "少件"));

            assertThat(view.status()).as("%s 后状态", reject).isEqualTo("REFUNDING");
            assertThat(view.action()).as("%s 后动作", reject).isEqualTo("REFUND");
            assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("REFUNDING");
            assertThat(db.selectEscrow(order.getOrderId()).getStatus())
                    .as("拒绝验收托管不变（仍 FROZEN）").isEqualTo("FROZEN");
            assertThat(split.commands()).as("拒绝验收不调分账").isEmpty();
            OrderEventEntity rejected = db.firstEvent(order.getOrderId(), "REJECTED");
            assertThat(rejected).as("%s 写 REJECTED 事件", reject).isNotNull();
            assertThat(rejected.getActorRole()).isEqualTo("CONSUMER");

            // 停在中态：再次验收（放款或再拒绝）一律 3007，不继续流转
            assertThatThrownBy(() -> service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null)))
                    .isInstanceOf(TradeBusinessException.class)
                    .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));
            assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("REFUNDING");
            assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("FROZEN");
        }
    }

    @Test
    @DisplayName("4.2 拒绝验收写明 result 后再次 FULL_REJECT 仍 3007（不重复写事件）")
    void repeatedRejectOnRefundingIsRejectedWith3007AndWritesNoSecondEvent() {
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        service.accept(orderNo, mfaBuyer(), new AcceptBody("FULL_REJECT", null, null));

        assertThatThrownBy(() -> service.accept(orderNo, mfaBuyer(), new AcceptBody("FULL_REJECT", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(db.eventsOf(order.getOrderId()))
                .filteredOn(e -> "REJECTED".equals(e.getEventType())).hasSize(1);
    }

    @Test
    @DisplayName("Ruling 1 从 SHIPPED 起两跳：COMPLETED，事件只有一条 ACCEPTED 且 note 含「由 SHIPPED 两跳」")
    void acceptFromShippedMakesTwoHopsWithoutSkippingPendingAcceptance() {
        OrderEntity order = seedOrder("SHIPPED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        AcceptResultView view = service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null));

        assertThat(view.status()).isEqualTo("COMPLETED");
        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("RELEASED");
        List<OrderEventEntity> events = db.eventsOf(order.getOrderId());
        assertThat(events).as("两跳仍只写一条 ACCEPTED 事件（不新增事件类型）").hasSize(1);
        assertThat(events.get(0).getEventType()).isEqualTo("ACCEPTED");
        assertThat(events.get(0).getNote()).contains("由 SHIPPED 两跳");
    }

    @Test
    @DisplayName("4.1 非待验收（PAID）验收 → 422 + 3007，不改任何数据行")
    void acceptOnPaidOrderIsRejectedWith3007() {
        OrderEntity order = seedOrder("PAID");

        assertThatThrownBy(() -> service.accept(OrderNumbers.toApi(order.getOrderId()),
                mfaBuyer(), new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("PAID");
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("FROZEN");
        assertThat(split.commands()).isEmpty();
    }

    @Test
    @DisplayName("4.3 分账端口抛异常：验收仍成功（COMPLETED），日志含「分账未执行」")
    void failingSplitPortDoesNotBlockAcceptAndLogs() {
        OrderCommandService withFailingSplit = serviceWithPorts(new RecordingDeliveryPort(), new FailingSplitPort());
        OrderEntity order = seedOrder("PENDING_ACCEPTANCE");

        try (LogCapture logs = new LogCapture(OrderCommandService.class)) {
            AcceptResultView view = withFailingSplit.accept(OrderNumbers.toApi(order.getOrderId()),
                    mfaBuyer(), new AcceptBody("ACCEPTED", null, null));
            assertThat(view.status()).isEqualTo("COMPLETED");
            assertThat(logs.hasMessage("分账未执行")).as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("RELEASED");
    }

    @Test
    @DisplayName("4.3/3.4 配送端口抛异常（坐标与取货点齐备时）：下单仍成功（PENDING_PAYMENT），日志含「配送单未建」")
    void failingDeliveryPortDoesNotBlockCreateAndLogs() {
        OrderCommandService withFailingDelivery =
                serviceWithPorts(new FailingDeliveryPort(), new RecordingSplitPort());

        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            OrderSubmitView view = withFailingDelivery.create(BUYER, "idem-delivery-fail",
                    new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                            "河北省石家庄市裕华区 XX 路 88 号", null, null,
                            new BigDecimal("114.5186"), new BigDecimal("38.0452")));
            assertThat(view.escrowStatus()).isEqualTo("FROZEN");
            assertThat(logs.hasMessage("配送单未建")).as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectOrder(db.selectAnyOrderId()).getStatus())
                .isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId())
                .as("端口抛异常时不得写配送单号").isNull();
    }

    // ------------------------------------------------------------------
    // 5.3 PROFILE 三事件幂等键 / 4.1-4.2 错态（父验收 FAIL 项）
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.3 create→pay→accept 三条 PROFILE 事件 bizId 两两不等，且分别以 :TRADE_ORDER_CREATED/:PAID/:ACCEPTED 结尾")
    void profileEventsForCreatePayAndAcceptHaveDistinctBizIds() {
        String orderNo = service.create(BUYER, "idem-profile-3", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer());
        service.ship(orderNo, seller(), new ShipBody(null, null));
        service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null));

        assertThat(profile.commands()).hasSize(3);
        List<String> bizIds = profile.commands().stream().map(ProfileEventCommand::bizId).toList();
        assertThat(bizIds).as("三条事件幂等键互不相同").doesNotHaveDuplicates();
        assertThat(bizIds.get(0)).endsWith(":" + OrderCommandService.PROFILE_ORDER_CREATED);
        assertThat(bizIds.get(1)).endsWith(":" + OrderCommandService.PROFILE_ORDER_PAID);
        assertThat(bizIds.get(2)).endsWith(":" + OrderCommandService.PROFILE_ORDER_ACCEPTED);
    }

    @Test
    @DisplayName("4.1 已 COMPLETED 订单再验收 → 422 + 3007，状态/托管/事件不变")
    void acceptCompletedOrderIsRejectedWith3007() {
        OrderEntity order = seedOrder("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("FROZEN");
        assertThat(db.eventsOf(order.getOrderId())).isEmpty();
    }

    @Test
    @DisplayName("4.2 REFUNDING 订单 pay / ship → 422 + 3007，状态与托管不变")
    void payAndShipOnRefundingOrderAreRejectedWith3007() {
        OrderEntity order = seedOrder("REFUNDING");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThatThrownBy(() -> service.pay(orderNo, buyer()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));
        assertThatThrownBy(() -> service.ship(orderNo, seller(), new ShipBody(null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertCode(e, ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(order.getOrderId()).getStatus()).isEqualTo("REFUNDING");
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("FROZEN");
        assertThat(db.firstEvent(order.getOrderId(), "PAID")).isNull();
        assertThat(db.firstEvent(order.getOrderId(), "SHIPPED")).isNull();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderCreateBody body(String itemId, int qty) {
        return new OrderCreateBody(itemId, qty, "李四", "13800138000",
                "河北省石家庄市裕华区 XX 路 88 号", null, null);
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", false);
    }

    private static OrderActor mfaBuyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }

    private OrderCommandService serviceWithPorts(DeliveryPort effectiveDelivery, SplitPort effectiveSplit) {
        // 取货点预置 s_2001（与本用例商品的 supplierId 一致）：带收货坐标时才会真走到配送端口
        return new OrderCommandService(
                db.orderDao(), db.orderEventDao(), prod, effectiveDelivery, effectiveSplit, profile,
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                guard, db, idGenerator, new HashChainService(),
                sellerAccounts, backfillOutlet, writeIdempotency, FEE_RATE,
                new StubSupplierPickupPort().bind("s_" + SELLER, new SupplierPickup(
                        "裕华区 XX 商铺 3 号门", new BigDecimal("114.511"), new BigDecimal("38.042"))),
                DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID);
    }

    private static OrderActor seller() {
        return new OrderActor(SELLER, "MERCHANT", false);
    }

    private OrderEntity seedOrder(String status) {
        return seed(db, status, LocalDateTime.of(2026, 11, 20, 10, 0));
    }

    private static OrderEntity seed(InMemoryTradeDb target, String status, LocalDateTime createdAt) {
        long orderId = target.orderCount() + 880_000L;
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(FEE_RATE);
        order.setStatus(status);
        order.setIdemKey("seed-" + UUID.randomUUID());
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("seed-hash");
        escrow.setCreatedAt(createdAt);
        target.seed(order, escrow);
        return order;
    }

    /** 断言异常码（统一出口只认 TradeBusinessException 的 code）。 */
    private static void assertCode(Throwable error, int expectedCode) {
        assertThat(error).isInstanceOf(TradeBusinessException.class);
        assertThat(((TradeBusinessException) error).code()).isEqualTo(expectedCode);
    }
}