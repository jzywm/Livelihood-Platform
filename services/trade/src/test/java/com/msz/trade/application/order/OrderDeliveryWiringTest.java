package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryItem;
import com.msz.trade.application.port.DeliveryPoint;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import com.msz.trade.testsupport.StubSupplierPickupPort;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import ch.qos.logback.classic.Level;

/**
 * 任务 3.4 / 3.6 验收：下单后的建配送单接入（{@link OrderDeliveryWiring}，design D3 / D4，口径 C-20 / C-21）。
 *
 * <p><b>三态必须都被覆盖</b>（tasks 3.4 原文）：</p>
 * <ol>
 *   <li><b>齐备建单</b>：收货坐标成对 + 取货点三字段齐备 → 调用一次 DELIVERY、写回 {@code delivery_order_id}；</li>
 *   <li><b>缺坐标跳过</b>：收货坐标缺失、或取货点未登记/部分登记 → <b>不调用</b>、列保持 {@code null}、
 *       记一条含原因的 WARN，订单照常成功；</li>
 *   <li><b>DELIVERY 超时跳过</b>：端口返回「未建」（5xx / 读超时 / 连不上 / 响应不可解析的统一表达）
 *       或直接抛异常 → 列保持 {@code null}、记 WARN、订单照常成功、不回滚、不重试。</li>
 * </ol>
 *
 * <p><b>写回口径</b>（design D4）：同一订单不写第二个不同的配送单号（先写者胜，条件更新 0 行只记 WARN）。</p>
 */
@DisplayName("任务 3.4/3.6：下单 → 取货点 + 收货点齐备才建配送单，成功写回、失败只记 WARN")
class OrderDeliveryWiringTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final String SUPPLIER_ID = "s_" + SELLER;
    private static final String RECEIVER_ADDRESS = "河北省石家庄市裕华区 XX 路 88 号";
    private static final String DELIVERY_ORDER_ID = "D-20261205001";
    private static final String INTERNAL_TOKEN = "wire-test-token";

    private InMemoryTradeDb db;
    private StubProdItemPort prod;
    private StubSupplierPickupPort pickup;
    private RecordingDeliveryPort delivery;
    private FakeOrderIdempotencyGuard guard;
    private SequenceIdGenerator idGenerator;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        prod = new StubProdItemPort().put(new ProdItemInfo(
                ITEM_ID, ITEM_NAME, new BigDecimal("128.50"), SUPPLIER_ID, "LISTED", "农资"));
        pickup = new StubSupplierPickupPort().bind(SUPPLIER_ID,
                new SupplierPickup("裕华区 XX 商铺 3 号门", new BigDecimal("114.511000"), new BigDecimal("38.042000")));
        delivery = new RecordingDeliveryPort(DELIVERY_ORDER_ID);
        guard = new FakeOrderIdempotencyGuard();
        idGenerator = new SequenceIdGenerator();
    }

    // ------------------------------------------------------------------
    // 三态①：齐备 → 建单 + 写回
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.4 坐标齐备 → 调用一次 DELIVERY，命令字段齐全，delivery_order_id 写回订单行")
    void completeCoordinatesCreateDeliveryAndWriteBack() {
        OrderCommandService service = service(delivery);

        OrderSubmitView view = service.create(BUYER, "idem-delivery-ok", bodyWithCoordinates());

        assertThat(delivery.commands()).hasSize(1);
        DeliveryCommand cmd = delivery.commands().get(0);
        assertThat(cmd.orderId()).as("交易单号进请求体 tradeOrderId").isEqualTo(view.orderId());
        assertThat(cmd.consumerId()).as("买家账号").isEqualTo(BUYER);
        assertThat(cmd.merchantId()).as("卖家 m_ 前缀（sellerId 取订单 seller_id）").isEqualTo("m_" + SELLER);
        assertThat(cmd.riderAccountId()).as("E-61 演示骑手缺省 20001（断字面量，避免与构造处同常量自证）")
                .isEqualTo(20001L);
        assertThat(cmd.merchantPickup()).as("取货点取 PROD 权威读数")
                .isEqualTo(new DeliveryPoint("裕华区 XX 商铺 3 号门",
                        new BigDecimal("114.511000"), new BigDecimal("38.042000")));
        assertThat(cmd.address()).as("收货点详址取订单收货地址快照 + 请求坐标")
                .isEqualTo(new DeliveryPoint(RECEIVER_ADDRESS,
                        new BigDecimal("114.5186"), new BigDecimal("38.0452")));
        assertThat(cmd.items()).as("商品清单").containsExactly(new DeliveryItem(ITEM_ID, 2));

        OrderEntity order = db.selectOrder(db.selectAnyOrderId());
        assertThat(order.getDeliveryOrderId()).as("配送单号写回 delivery_order_id")
                .isEqualTo(DELIVERY_ORDER_ID);
        assertThat(order.getStatus()).as("订单状态不受建配送单影响").isEqualTo("PENDING_PAYMENT");
    }

    // ------------------------------------------------------------------
    // 三态②：缺坐标 / 取货点缺失 → 跳过
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.4 未带收货坐标 → 不调用 DELIVERY、列保持 null、WARN 含原因，订单照常成功")
    void missingReceiverCoordinatesSkipDeliveryWithWarn() {
        OrderCommandService service = service(delivery);

        OrderSubmitView view;
        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            view = service.create(BUYER, "idem-delivery-nocoord",
                    new OrderCreateBody(ITEM_ID, 2, "李四", "13800138000", RECEIVER_ADDRESS, null, null));
            assertThat(view.escrowStatus()).as("订单照常成功").isEqualTo("FROZEN");
            assertThat(logs.hasMessage(Level.WARN, "收货坐标缺失")).as("实际日志：%s", logs.allMessages())
                    .isTrue();
        }
        assertThat(delivery.commands()).as("缺坐标 MUST NOT 调用建单接口").isEmpty();
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId()).isNull();
    }

    @Test
    @DisplayName("3.4 供应商未登记取货点（pickup=null）→ 不调用 DELIVERY、列 null、WARN 含「取货点」")
    void missingPickupSkipsDeliveryWithWarn() {
        pickup.bind(SUPPLIER_ID, null);
        OrderCommandService service = service(delivery);

        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            service.create(BUYER, "idem-delivery-nopickup", bodyWithCoordinates());
            assertThat(logs.hasMessage(Level.WARN, "取货点")).as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(delivery.commands()).isEmpty();
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId()).isNull();
    }

    @Test
    @DisplayName("3.4 取货点仅部分登记（缺经度）→ 按未登记处理，不建单")
    void partialPickupIsTreatedAsMissing() {
        pickup.bind(SUPPLIER_ID, new SupplierPickup("裕华区 XX 商铺", null, new BigDecimal("38.042")));
        OrderCommandService service = service(delivery);

        service.create(BUYER, "idem-delivery-partial", bodyWithCoordinates());

        assertThat(delivery.commands()).as("部分登记 = 无取货点").isEmpty();
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId()).isNull();
    }

    // ------------------------------------------------------------------
    // G2：收货详址超过 DELIVERY 契约上限（>200）→ 不建单，不截断
    // ------------------------------------------------------------------

    @Test
    @DisplayName("G2 receiverAddress 超长（>200，DELIVERY address.detail maxLength）→ 不调用 DELIVERY、"
            + "不截断、WARN 含「receiverAddress 超长>200」与订单号")
    void tooLongReceiverAddressSkipsDeliveryWithWarn() {
        String overlongAddress = "A".repeat(201);
        OrderCommandService service = service(delivery);

        OrderSubmitView view;
        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            view = service.create(BUYER, "idem-delivery-addr-toolong",
                    new OrderCreateBody(ITEM_ID, 2, "李四", "13800138000", overlongAddress, null, null,
                            new BigDecimal("114.5186"), new BigDecimal("38.0452")));
            assertThat(view.escrowStatus()).as("订单照常成功").isEqualTo("FROZEN");
            assertThat(logs.hasMessage(Level.WARN, "receiverAddress 超长>200"))
                    .as("WARN 必须含超长原因，实际日志：%s", logs.allMessages()).isTrue();
            assertThat(logs.hasMessage(Level.WARN, view.orderId())).as("WARN 必须含订单号").isTrue();
        }
        assertThat(delivery.commands()).as("超长即不建单：MUST NOT 调用 DELIVERY").isEmpty();
        OrderEntity order = db.selectOrder(db.selectAnyOrderId());
        assertThat(order.getDeliveryOrderId()).isNull();
        assertThat(order.getReceiverAddress()).as("地址不截断（仍为原文 201 字符）").hasSize(201);
    }

    // ------------------------------------------------------------------
    // 三态③：DELIVERY 超时 / 5xx / 异常 → 跳过但不阻断
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.4 DELIVERY 超时（端口返回未建）→ 列 null、WARN 含订单号，订单照常成功、不重试")
    void deliveryTimeoutKeepsOrderAndSkipsWriteBack() {
        RecordingDeliveryPort timingOut = new RecordingDeliveryPort();
        OrderCommandService service = service(timingOut);

        OrderSubmitView view;
        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            view = service.create(BUYER, "idem-delivery-timeout", bodyWithCoordinates());
            assertThat(view.escrowStatus()).isEqualTo("FROZEN");
            assertThat(logs.hasMessage(Level.WARN, "配送单未建")).as("实际日志：%s", logs.allMessages()).isTrue();
            assertThat(logs.hasMessage(Level.WARN, view.orderId())).as("WARN 必须含订单号")
                    .isTrue();
        }
        assertThat(timingOut.commands()).as("超时后不重试：只调用一次").hasSize(1);
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId()).isNull();
        assertThat(db.orderCount()).as("订单不被回滚").isEqualTo(1);
        assertThat(db.escrowCount()).as("托管不被回滚").isEqualTo(1);
    }

    @Test
    @DisplayName("3.4 配送端口直接抛异常 → 吞掉、订单照常成功、列 null")
    void throwingDeliveryPortDoesNotBlockOrder() {
        OrderCommandService service = service(new DeliveryPort() {
            @Override
            public DeliveryResult createForOrder(DeliveryCommand cmd) {
                throw new IllegalStateException("模拟 DELIVERY 连接失败");
            }
        });

        OrderSubmitView view = service.create(BUYER, "idem-delivery-throw", bodyWithCoordinates());

        assertThat(view.orderId()).startsWith("O-");
        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId()).isNull();
    }

    // ------------------------------------------------------------------
    // 写回口径：同一订单不写第二个单号
    // ------------------------------------------------------------------

    @Test
    @DisplayName("3.4 订单已有配送单号 → 不覆盖（先写者胜），只记 WARN")
    void existingDeliveryOrderIdIsNotOverwritten() {
        OrderCommandService service = service(delivery);
        service.create(BUYER, "idem-delivery-first", bodyWithCoordinates());
        long orderId = db.selectAnyOrderId();
        assertThat(db.selectOrder(orderId).getDeliveryOrderId()).isEqualTo(DELIVERY_ORDER_ID);

        // 同一行再编排一次（模拟重复触发）：条件更新 0 行，不得写入第二个不同的单号
        OrderDeliveryWiring wiring = new OrderDeliveryWiring(new RecordingDeliveryPort("D-20261205999"),
                pickup, db.orderDao(), DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID);
        OrderEntity order = db.selectOrder(orderId);
        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            wiring.afterOrderCreated(order, SUPPLIER_ID, new BigDecimal("114.5186"), new BigDecimal("38.0452"));
            assertThat(logs.hasMessage(Level.WARN, "未写回")).as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(db.selectOrder(orderId).getDeliveryOrderId()).as("同一订单 MUST NOT 写第二个单号")
                .isEqualTo(DELIVERY_ORDER_ID);
    }

    @Test
    @DisplayName("3.4 取货点读取不再重复请求：DELIVERY 只按一次下单调用一次（不重试）")
    void deliveryIsCalledExactlyOncePerOrder() {
        OrderCommandService service = service(delivery);

        service.create(BUYER, "idem-delivery-once", bodyWithCoordinates());

        assertThat(delivery.commands()).hasSize(1);
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    /** 完整装配（生产同构）：取货点走替身、骑手取 E-61 缺省。 */
    private OrderCommandService service(DeliveryPort effectiveDelivery) {
        return new OrderCommandService(
                db.orderDao(), db.orderEventDao(), prod, effectiveDelivery, new RecordingSplitPort(),
                new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                guard, db, idGenerator, new HashChainService(),
                new StubSellerAccountPort().bind(SUPPLIER_ID, SELLER),
                new StockBackfillOutlet(new com.msz.trade.testsupport.RecordingStockBackfillPort()),
                new OrderWriteIdempotency(new InMemoryIdempotencyStore()),
                new BigDecimal("0.01"),
                pickup,
                20001L);
    }

    /** 带成对收货坐标的下单请求（坐标齐备态）。 */
    private static OrderCreateBody bodyWithCoordinates() {
        return new OrderCreateBody(ITEM_ID, 2, "李四", "13800138000", RECEIVER_ADDRESS, null, null,
                new BigDecimal("114.5186"), new BigDecimal("38.0452"));
    }
}