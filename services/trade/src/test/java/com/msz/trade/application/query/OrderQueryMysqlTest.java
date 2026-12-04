package com.msz.trade.application.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.infrastructure.sharding.OrderMonthCatalog;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderDetailResultView;
import com.msz.trade.pojo.vo.OrderEventView;
import com.msz.trade.pojo.vo.OrderEventsResultView;
import com.msz.trade.pojo.vo.OrderItemView;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 6.1 ~ 6.3 / 4.1 两跳的<b>真库</b>验收（{@code TRADE_IT_MYSQL=true} 门控，MySQL 3307）。
 *
 * <p><b>为什么必须真库</b>：跨月合并的正确性取决于「月表路由是否按 createdAt 落到
 * {@code order_202610}/{@code order_202611}」与「真实 ORDER BY / COUNT 是否与内存归并同序」；
 * 验收两跳取决于两条条件 UPDATE 是否真的在同一事务里依次生效。这些只有 MySQL 能证明。</p>
 *
 * <p><b>库生命周期</b>：{@code DROP/CREATE DATABASE trade_query_it} + 生产 Flyway 脚本迁移；
 * 另现造 {@code order_202610}/{@code escrow_202610} 两张上月表，用例结束删除（不碰其它库）。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 6.1-6.3 / 4.1：查询面与验收两跳真库验收（MySQL 3307）")
class OrderQueryMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_query_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final long BUYER = 7101L;
    private static final long OTHER_BUYER = 7102L;
    private static final long SELLER = 7201L;
    private static final long OTHER_ACCOUNT = 7900L;
    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");

    private static final LocalDateTime OCTOBER = LocalDateTime.of(2026, 10, 1, 0, 0);
    private static final LocalDateTime NOVEMBER = LocalDateTime.of(2026, 11, 1, 0, 0);

    private static final AtomicLong ORDER_IDS = new AtomicLong(20_000_000L);
    private static final AtomicLong EVENT_IDS = new AtomicLong(30_000_000L);

    /** 全类共用号源：每个 service 实例各自从 1001 起号会撞 order_event 主键（雪花在生产里全局唯一）。 */
    private static final SequenceIdGenerator ID_GENERATOR = new SequenceIdGenerator();

    private static DataSource dataSource;
    private static OrderDao orderDao;
    private static EscrowDao escrowDao;
    private static OrderEventDao orderEventDao;
    private static OrderQueryService queryService;
    private static RecordingSplitPort splitPort;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();
        createExtraMonthTables();

        dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
        var configuration = new com.msz.trade.config.TradeShardingConfiguration();
        var sessionFactory = new TradeDaoSupport(
                configuration.orderMonthlyShardingInterceptor(),
                configuration.escrowMonthlyShardingInterceptor()).factory(dataSource);
        orderDao = new OrderDao(sessionFactory);
        escrowDao = new EscrowDao(sessionFactory);
        orderEventDao = new OrderEventDao(sessionFactory);
        OrderMonthCatalog monthCatalog = new OrderMonthCatalog(dataSource, 1L);
        queryService = new OrderQueryService(orderDao, escrowDao, orderEventDao, monthCatalog);
        splitPort = new RecordingSplitPort();
    }

    @AfterAll
    static void dropDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
        }
    }

    // ------------------------------------------------------------------
    // 6.1 列表
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.1 真库：卖家跨 202610 + 202611 两张月表合并分页，total 与第 1/2/4 页切片正确")
    void sellerListMergesTwoRealMonthTables() {
        long seller = 7_300L;
        long buyer = 7_400L;
        OrderEntity oct1 = seedOrder(buyer, seller, "PAID", LocalDateTime.of(2026, 10, 1, 9, 0));
        OrderEntity oct2 = seedOrder(buyer, seller, "PAID", LocalDateTime.of(2026, 10, 2, 9, 0));
        OrderEntity oct3 = seedOrder(buyer, seller, "PAID", LocalDateTime.of(2026, 10, 3, 9, 0));
        OrderEntity nov1 = seedOrder(buyer, seller, "SHIPPED", LocalDateTime.of(2026, 11, 1, 9, 0));
        OrderEntity nov2 = seedOrder(buyer, seller, "SHIPPED", LocalDateTime.of(2026, 11, 2, 9, 0));
        OrderEntity nov3 = seedOrder(buyer, seller, "SHIPPED", LocalDateTime.of(2026, 11, 3, 9, 0));
        OrderEntity nov4 = seedOrder(buyer, seller, "SHIPPED", LocalDateTime.of(2026, 11, 4, 9, 0));
        // 别的卖家不得混入
        seedOrder(buyer, seller + 1, "PAID", LocalDateTime.of(2026, 11, 5, 9, 0));

        PageResult<OrderItemView> first = queryService.list(
                new OrderActor(seller, "MERCHANT", false), null, 1, 3);
        assertThat(first.total()).as("各月 count 之和").isEqualTo(7);
        assertThat(first.list()).extracting(OrderItemView::orderId).containsExactly(
                OrderNumbers.toApi(nov4.getOrderId()),
                OrderNumbers.toApi(nov3.getOrderId()),
                OrderNumbers.toApi(nov2.getOrderId()));

        PageResult<OrderItemView> second = queryService.list(
                new OrderActor(seller, "MERCHANT", false), null, 2, 3);
        assertThat(second.list()).extracting(OrderItemView::orderId).containsExactly(
                OrderNumbers.toApi(nov1.getOrderId()),
                OrderNumbers.toApi(oct3.getOrderId()),
                OrderNumbers.toApi(oct2.getOrderId()));

        PageResult<OrderItemView> third = queryService.list(
                new OrderActor(seller, "MERCHANT", false), null, 3, 3);
        assertThat(third.list()).extracting(OrderItemView::orderId)
                .containsExactly(OrderNumbers.toApi(oct1.getOrderId()));

        PageResult<OrderItemView> filtered = queryService.list(
                new OrderActor(seller, "MERCHANT", false), "SHIPPED", 1, 3);
        assertThat(filtered.total()).as("status 筛在两张月表上都生效").isEqualTo(4);

        assertThatThrownBy(() -> queryService.list(
                new OrderActor(seller, "MERCHANT", false), "PENDING", 1, 3))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_RANGE));
    }

    @Test
    @DisplayName("6.1 真库：买家只剩自己的单（含跨月），他人单不进")
    void buyerOnlySeesOwnOrders() {
        long buyer = 7_500L;
        OrderEntity ownOct = seedOrder(buyer, 7_600L, "PAID", LocalDateTime.of(2026, 10, 8, 9, 0));
        OrderEntity ownNov = seedOrder(buyer, 7_600L, "PAID", LocalDateTime.of(2026, 11, 8, 9, 0));
        seedOrder(buyer + 1, 7_600L, "PAID", LocalDateTime.of(2026, 11, 9, 9, 0));

        PageResult<OrderItemView> page = queryService.list(
                new OrderActor(buyer, "CONSUMER", false), null, 1, 20);

        assertThat(page.total()).isEqualTo(2);
        assertThat(page.list()).extracting(OrderItemView::orderId).containsExactly(
                OrderNumbers.toApi(ownNov.getOrderId()),
                OrderNumbers.toApi(ownOct.getOrderId()));
    }

    // ------------------------------------------------------------------
    // 6.2 详情
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.2 真库：详情三块齐全、split.status=PENDING、fee=1.29 / goods=127.21（BigDecimal）")
    void detailAggregatesOrderEscrowAndSplit() {
        OrderEntity order = seedOrder(BUYER, SELLER, "PENDING_ACCEPTANCE", LocalDateTime.of(2026, 11, 10, 9, 0));

        OrderDetailResultView detail = queryService.detail(
                OrderNumbers.toApi(order.getOrderId()), new OrderActor(order.getBuyerId(), "CONSUMER", false));

        assertThat(detail.order().orderId()).isEqualTo(OrderNumbers.toApi(order.getOrderId()));
        assertThat(detail.order().totalAmount()).isEqualByComparingTo("128.50");
        assertThat(detail.escrow()).isNotNull();
        assertThat(detail.escrow().status()).isEqualTo("FROZEN");
        assertThat(detail.split().status()).isEqualTo("PENDING");
        assertThat(detail.split().feeAmount()).isEqualByComparingTo("1.29");
        assertThat(detail.split().goodsAmount()).isEqualByComparingTo("127.21");
        assertThat(detail.escrow().amount()).isInstanceOf(BigDecimal.class);
        assertThat(detail.split().feeAmount()).isInstanceOf(BigDecimal.class);
    }

    // ------------------------------------------------------------------
    // 6.3 时间轴
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.3 真库：4 条事件按 occurred_at 升序（乱序写入），actorRole/note 正确")
    void eventsAreReadAscendingFromRealTable() {
        OrderEntity order = seedOrderWithoutEvent(BUYER, SELLER, "COMPLETED", LocalDateTime.of(2026, 11, 11, 9, 0));
        LocalDateTime base = LocalDateTime.of(2026, 11, 11, 9, 0);
        // 写入顺序故意是 ACCEPTED → PAID → CREATED → SHIPPED，靠 SQL 的 ORDER BY 纠正
        seedEvent(order, "ACCEPTED", "CONSUMER", base.plusDays(3), null);
        seedEvent(order, "PAID", "CONSUMER", base.plusDays(1), null);
        seedEvent(order, "CREATED", "CONSUMER", base, null);
        seedEvent(order, "SHIPPED", "MERCHANT", base.plusDays(2), "物流单号 SF-REAL");

        OrderEventsResultView result = queryService.events(
                OrderNumbers.toApi(order.getOrderId()), new OrderActor(order.getBuyerId(), "CONSUMER", false));

        assertThat(result.events()).hasSize(4);
        assertThat(result.events()).extracting(OrderEventView::status).containsExactly(
                "PENDING_PAYMENT", "PAID", "SHIPPED", "COMPLETED");
        assertThat(result.events().get(2).actorRole()).isEqualTo("MERCHANT");
        assertThat(result.events().get(2).note()).contains("SF-REAL");
        List<LocalDateTime> times = result.events().stream().map(OrderEventView::occurredAt).toList();
        for (int i = 1; i < times.size(); i++) {
            assertThat(times.get(i)).isAfter(times.get(i - 1));
        }
    }

    @Test
    @DisplayName("6.3 真库：无事件回空数组；无关账户 403 + 2002")
    void emptyEventsAndUnrelatedAccount() {
        OrderEntity order = seedOrderWithoutEvent(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 12, 9, 0));
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        assertThat(queryService.events(orderNo, new OrderActor(BUYER, "CONSUMER", false)).events()).isEmpty();

        assertThatThrownBy(() -> queryService.events(orderNo, new OrderActor(OTHER_ACCOUNT, "CONSUMER", false)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.FORBIDDEN));
        assertThat(queryService.events(orderNo, new OrderActor(OTHER_ACCOUNT, "REGULATOR", true)).events())
                .as("监管只读时间轴可读").isEmpty();
    }

    // ------------------------------------------------------------------
    // 4.1 两跳（真库事务）
    // ------------------------------------------------------------------

    @Test
    @DisplayName("4.1 真库两跳：SHIPPED 验收 → COMPLETED + 托管 RELEASED + accepted_at 落库 + 单条 ACCEPTED 事件")
    void acceptFromShippedMakesTwoHopsInRealTransaction() {
        OrderEntity order = seedOrder(BUYER, SELLER, "SHIPPED", LocalDateTime.of(2026, 11, 13, 9, 0));
        seedEvent(order, "SHIPPED", "MERCHANT", LocalDateTime.of(2026, 11, 13, 10, 0), "SF-REAL");
        long eventsBefore = orderEventDao.countByOrderId(order.getOrderId());
        OrderCommandService service = newCommandService(new RecordingDeliveryPort(), splitPort);

        AcceptResultView view = service.accept(OrderNumbers.toApi(order.getOrderId()),
                new OrderActor(BUYER, "CONSUMER", true), new AcceptBody("ACCEPTED", null, "验收通过"));

        assertThat(view.status()).isEqualTo("COMPLETED");
        OrderEntity stored = orderDao.selectByOrderIdOnly(order.getOrderId(), NOVEMBER);
        assertThat(stored.getStatus()).isEqualTo("COMPLETED");
        assertThat(stored.getAcceptedAt()).isNotNull();
        assertThat(escrowDao.selectByOrderId(order.getOrderId(), BUYER, NOVEMBER).getStatus())
                .isEqualTo("RELEASED");
        assertThat(orderEventDao.countByOrderId(order.getOrderId()))
                .as("两跳只新增 1 条 ACCEPTED 事件").isEqualTo(eventsBefore + 1);
        List<OrderEventEntity> events = orderEventDao.selectByOrderIdOrderByOccurredAt(order.getOrderId());
        OrderEventEntity last = events.get(events.size() - 1);
        assertThat(last.getEventType()).isEqualTo("ACCEPTED");
        assertThat(last.getNote()).contains("由 SHIPPED 两跳");
        assertThat(splitPort.commands()).isNotEmpty();
    }

    @Test
    @DisplayName("4.2 真库拒绝：REFUNDING + 托管仍 FROZEN + 再次验收 3007")
    void rejectKeepsEscrowFrozenInRealTable() {
        OrderEntity order = seedOrder(BUYER, SELLER, "PENDING_ACCEPTANCE", LocalDateTime.of(2026, 11, 14, 9, 0));
        OrderCommandService service = newCommandService(new RecordingDeliveryPort(), splitPort);
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        OrderActor buyer = new OrderActor(BUYER, "CONSUMER", true);

        AcceptResultView view = service.accept(orderNo, buyer, new AcceptBody("FULL_REJECT", null, "破损"));

        assertThat(view.status()).isEqualTo("REFUNDING");
        assertThat(view.action()).isEqualTo("REFUND");
        assertThat(orderDao.selectByOrderIdOnly(order.getOrderId(), NOVEMBER).getStatus()).isEqualTo("REFUNDING");
        assertThat(escrowDao.selectByOrderId(order.getOrderId(), BUYER, NOVEMBER).getStatus())
                .as("拒绝验收托管不变").isEqualTo("FROZEN");

        assertThatThrownBy(() -> service.accept(orderNo, buyer, new AcceptBody("ACCEPTED", null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(orderDao.selectByOrderIdOnly(order.getOrderId(), NOVEMBER).getStatus()).isEqualTo("REFUNDING");
    }

    @Test
    @DisplayName("4.3 真库：分账端口抛异常时验收仍 COMPLETED + 托管 RELEASED，日志含「分账未执行」")
    void failingSplitPortDoesNotBlockAcceptInRealTable() {
        OrderEntity order = seedOrder(BUYER, SELLER, "PENDING_ACCEPTANCE", LocalDateTime.of(2026, 11, 15, 9, 0));
        OrderCommandService service = newCommandService(new RecordingDeliveryPort(), new FailingSplitPort());

        try (LogCapture logs = new LogCapture(OrderCommandService.class)) {
            AcceptResultView view = service.accept(OrderNumbers.toApi(order.getOrderId()),
                    new OrderActor(BUYER, "CONSUMER", true), new AcceptBody("ACCEPTED", null, null));
            assertThat(view.status()).isEqualTo("COMPLETED");
            assertThat(logs.hasMessage("分账未执行")).as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(escrowDao.selectByOrderId(order.getOrderId(), BUYER, NOVEMBER).getStatus())
                .isEqualTo("RELEASED");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static OrderCommandService newCommandService(
            com.msz.trade.application.port.DeliveryPort delivery, SplitPort split) {
        StubProdItemPort prod = new StubProdItemPort().put(new ProdItemInfo(
                ITEM_ID, ITEM_NAME, new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
        return com.msz.trade.testsupport.TradeServiceFixture.service(
                orderDao, orderEventDao, prod, delivery, split,
                new RecordingProfileEventPort(), new FakeOrderIdempotencyGuard(true),
                new OrderMonthCatalog(dataSource, 1L), ID_GENERATOR,
                new HashChainService(), FEE_RATE);
    }

    private static OrderEntity seedOrder(long buyerId, long sellerId, String status, LocalDateTime createdAt) {
        OrderEntity order = newOrderRow(buyerId, sellerId, status, createdAt);
        orderDao.insertWithEscrowAndEvent(order, escrowRow(order), eventRow(order, "CREATED",
                "CONSUMER", createdAt, null));
        return order;
    }

    /** 只落订单 + 托管、不写事件（时间轴空数组用例）。 */
    private static OrderEntity seedOrderWithoutEvent(long buyerId, long sellerId, String status,
                                                     LocalDateTime createdAt) {
        OrderEntity order = newOrderRow(buyerId, sellerId, status, createdAt);
        orderDao.insert(order);
        escrowDao.insert(escrowRow(order));
        return order;
    }

    private static void seedEvent(OrderEntity order, String type, String role, LocalDateTime at, String note) {
        orderEventDao.insert(eventRow(order, type, role, at, note));
    }

    private static OrderEntity newOrderRow(long buyerId, long sellerId, String status, LocalDateTime createdAt) {
        long orderId = ORDER_IDS.incrementAndGet();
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
        order.setFeeRate(FEE_RATE);
        order.setStatus(status);
        order.setIdemKey("query-mysql-" + orderId);
        order.setCreatedAt(createdAt);
        return order;
    }

    private static EscrowEntity escrowRow(OrderEntity order) {
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(order.getOrderId() + 100_000_000L);
        escrow.setOrderId(order.getOrderId());
        escrow.setBuyerId(order.getBuyerId());
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("query-mysql-hash-" + order.getOrderId());
        escrow.setCreatedAt(order.getCreatedAt());
        return escrow;
    }

    private static OrderEventEntity eventRow(OrderEntity order, String type, String role,
                                             LocalDateTime at, String note) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(EVENT_IDS.incrementAndGet());
        event.setOrderId(order.getOrderId());
        event.setEventType(type);
        event.setActorRole(role);
        event.setActorId(order.getBuyerId());
        event.setNote(note);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        return event;
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
    }

    /** V1 只建 202611：现造上月表，用于跨月合并用例。 */
    private static void createExtraMonthTables() throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("CREATE TABLE order_202610 LIKE order_202611");
            statement.execute("CREATE TABLE escrow_202610 LIKE escrow_202611");
        }
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }
}