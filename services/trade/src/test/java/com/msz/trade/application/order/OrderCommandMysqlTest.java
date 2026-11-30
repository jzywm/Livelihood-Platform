package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.infrastructure.sharding.OrderMonthCatalog;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.pojo.vo.PayView;
import com.msz.trade.pojo.vo.ShipView;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.config.TradeShardingConfiguration;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 3.1 ~ 3.5 的<b>真库</b>验收（{@code TRADE_IT_MYSQL=true} 门控；本机无 Redis、无 PROD，
 * 故幂等第 1 层用内存替身、出向端口用记录型替身）。
 *
 * <p><b>为什么必须真库</b>：条件更新（{@code UPDATE ... WHERE status = 期望旧值}）是不是真的按
 * 影响行数判定、{@code uk_idem} 是不是真的在 DB 层唯一、订单+托管+首条事件是不是真的同事务——
 * 只有 MySQL 能证明。</p>
 *
 * <p><b>库生命周期</b>：{@code DROP/CREATE DATABASE trade_order_it} + 生产 Flyway 脚本迁移，
 * 不碰其它库；另现造 {@code order_202610}/{@code escrow_202610} 两张上月表用于「月表定位命中正确表」
 * （Ruling 2：按 {@code information_schema} 目录逐月试查，不依赖 ID 内嵌时间戳），用例结束删除。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 3.1-3.5：真库验收（MySQL 3307）")
class OrderCommandMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_order_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_ID_2 = "item_20260901002";
    private static final long SELLER = 2001L;

    /** V1 只建 202611；上月表由本类现造（对齐 TradeDataMysqlTest 的做法）。 */
    private static final LocalDateTime NOVEMBER = LocalDateTime.of(2026, 11, 1, 0, 0);
    private static final LocalDateTime OCTOBER = LocalDateTime.of(2026, 10, 1, 0, 0);

    private static DataSource dataSource;
    private static OrderDao orderDao;
    private static EscrowDao escrowDao;
    private static OrderEventDao orderEventDao;
    private static OrderCommandService service;
    private static StubProdItemPort prodItems;
    /** 全类共用号源：不同 service 实例各自从 1001 起号会撞主键（雪花在生产里全局唯一）。 */
    private static final SequenceIdGenerator ID_GENERATOR = new SequenceIdGenerator();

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
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        var sessionFactory = new TradeDaoSupport(
                configuration.orderMonthlyShardingInterceptor(),
                configuration.escrowMonthlyShardingInterceptor()).factory(dataSource);
        orderDao = new OrderDao(sessionFactory);
        escrowDao = new EscrowDao(sessionFactory);
        orderEventDao = new OrderEventDao(sessionFactory);

        prodItems = new StubProdItemPort()
                .put(new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"),
                        "s_" + SELLER, "LISTED", "农资"))
                .put(new ProdItemInfo(ITEM_ID_2, "复合肥（40kg/袋）", new BigDecimal("99.90"),
                        "s_" + SELLER, "LISTED", "农资"));
        service = newService(new FakeOrderIdempotencyGuard());
    }

    @AfterAll
    static void dropExtraMonthTables() throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP TABLE IF EXISTS order_202610");
            statement.execute("DROP TABLE IF EXISTS escrow_202610");
        }
    }

    private static OrderCommandService newService(OrderIdempotencyGuard guard) {
        return new OrderCommandService(
                orderDao, orderEventDao, prodItems,
                new RecordingDeliveryPort(), new RecordingSplitPort(), new RecordingProfileEventPort(), guard,
                new OrderMonthCatalog(dataSource, 1L), ID_GENERATOR,
                new HashChainService(), new BigDecimal("0.01"));
    }

    @Test
    @DisplayName("3.1 下单：订单 PENDING_PAYMENT + 托管 FROZEN（amount=总额）+ 首条 CREATED 事件同事务落库")
    void createOrderWritesOrderEscrowAndFirstEventInOneTransaction() {
        long buyerId = 5001L;
        OrderSubmitView view = service.create(buyerId, "mysql-create-1", body(ITEM_ID, 2));

        assertThat(view.orderId()).startsWith("O-");
        assertThat(view.escrowStatus()).isEqualTo("FROZEN");

        long orderId = OrderNumbers.parse(view.orderId());
        OrderEntity order = orderDao.selectByOrderIdOnly(orderId, NOVEMBER);
        assertThat(order).isNotNull();
        assertThat(order.getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(order.getTotalAmount()).isEqualByComparingTo("257.00");
        assertThat(order.getFeeRate()).isEqualByComparingTo("0.01");
        assertThat(order.getIdemKey()).isEqualTo("mysql-create-1");

        EscrowEntity escrow = escrowDao.selectByOrderId(orderId, buyerId, order.getCreatedAt());
        assertThat(escrow).isNotNull();
        assertThat(escrow.getStatus()).isEqualTo("FROZEN");
        assertThat(escrow.getAmount()).as("托管金额 = 订单总额（1:1，Ruling 6）")
                .isEqualByComparingTo(order.getTotalAmount());

        List<OrderEventEntity> events = orderEventDao.selectByOrderIdOrderByOccurredAt(orderId);
        assertThat(events).hasSize(1);
        assertThat(events.get(0).getEventType()).isEqualTo("CREATED");
        assertThat(events.get(0).getActorRole()).isEqualTo("CONSUMER");
    }

    @Test
    @DisplayName("3.1 同键重放（Redis 层）→ 3008，订单数仍为 1")
    void sameKeyReplayIsRejectedWith3008AndLeavesOneOrder() {
        long buyerId = 5002L;
        service.create(buyerId, "mysql-replay", body(ITEM_ID, 1));

        assertThatThrownBy(() -> service.create(buyerId, "mysql-replay", body(ITEM_ID, 1)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(orderDao.countByBuyer(buyerId, NOVEMBER)).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 同键不同商品（Redis 层降级，只靠 uk_idem）→ 3008，原订单不被覆盖")
    void sameKeyDifferentItemIsRejectedByUkIdemWith3008() {
        long buyerId = 5003L;
        OrderCommandService dbLayer = newService(new FakeOrderIdempotencyGuard(true));
        OrderSubmitView first = dbLayer.create(buyerId, "mysql-uk-idem", body(ITEM_ID, 1));

        assertThatThrownBy(() -> dbLayer.create(buyerId, "mysql-uk-idem", body(ITEM_ID_2, 4)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(orderDao.countByBuyer(buyerId, NOVEMBER)).isEqualTo(1);
        OrderEntity stored = orderDao.selectByOrderIdOnly(OrderNumbers.parse(first.orderId()), NOVEMBER);
        assertThat(stored.getItemId()).isEqualTo(ITEM_ID);
        assertThat(stored.getQty()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 首次支付 PAID + simulated=true；重复支付返回同一 paidAt，paid_at 源事件不被改写")
    void payTwiceKeepsFirstPaidAt() {
        long buyerId = 5004L;
        String orderNo = service.create(buyerId, "mysql-pay", body(ITEM_ID, 1)).orderId();

        PayView first = service.pay(orderNo, buyer(buyerId));
        PayView second = service.pay(orderNo, buyer(buyerId));

        assertThat(first.status()).isEqualTo("PAID");
        assertThat(first.simulated()).isTrue();
        assertThat(second.paidAt()).isEqualTo(first.paidAt());
        long orderId = OrderNumbers.parse(orderNo);
        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus()).isEqualTo("PAID");
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, firstMonthOf(orderId)).getStatus())
                .as("支付不改托管金额/状态").isEqualTo("FROZEN");
        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "PAID"))
                .as("重复支付不得新增 PAID 事件").isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 SHIPPED 订单支付 → 422 + 3007，状态不变")
    void payShippedOrderIsRejectedWith3007() {
        long buyerId = 5005L;
        String orderNo = service.create(buyerId, "mysql-pay-shipped", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);
        assertThat(orderDao.updateStatus(orderId, "PENDING_PAYMENT", "SHIPPED",
                LocalDateTime.of(2026, 11, 20, 10, 0))).isEqualTo(1);

        assertThatThrownBy(() -> service.pay(orderNo, buyer(buyerId)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus()).isEqualTo("SHIPPED");
    }

    @Test
    @DisplayName("3.3 取消：CLOSED + 托管 REFUNDED（条件更新），日志含「回补待定 P-30」且不回补库存")
    void cancelClosesOrderAndRefundsEscrow() {
        long buyerId = 5006L;
        String orderNo = service.create(buyerId, "mysql-cancel", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);

        try (LogCapture logs = new LogCapture(OrderCommandService.class)) {
            var view = service.cancel(orderNo, buyer(buyerId));
            assertThat(view.status()).isEqualTo("CLOSED");
            assertThat(logs.hasMessage("回补待定 P-30")).isTrue();
        }

        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus()).isEqualTo("CLOSED");
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, firstMonthOf(orderId)).getStatus())
                .isEqualTo("REFUNDED");
        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isEqualTo(1);
    }

    @Test
    @DisplayName("3.3 已支付订单取消 → 422 + 3007，订单仍 PAID、托管仍 FROZEN")
    void cancelPaidOrderIsRejectedWith3007() {
        long buyerId = 5007L;
        String orderNo = service.create(buyerId, "mysql-cancel-paid", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer(buyerId));
        long orderId = OrderNumbers.parse(orderNo);

        assertThatThrownBy(() -> service.cancel(orderNo, buyer(buyerId)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus()).isEqualTo("PAID");
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, firstMonthOf(orderId)).getStatus())
                .isEqualTo("FROZEN");
    }

    @Test
    @DisplayName("3.3 发货：PAID → SHIPPED；重复发货 3007 且 shipped_at 不被改写")
    void shipOnlyFromPaidAndRepeatIsRejected() {
        long buyerId = 5008L;
        String orderNo = service.create(buyerId, "mysql-ship", body(ITEM_ID, 1)).orderId();
        service.pay(orderNo, buyer(buyerId));
        long orderId = OrderNumbers.parse(orderNo);

        ShipView view = service.ship(orderNo, seller(), new com.msz.trade.pojo.dto.ShipBody("SF1", "顺丰"));
        LocalDateTime shippedAt = orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getShippedAt();
        assertThat(view.status()).isEqualTo("SHIPPED");
        assertThat(shippedAt).isNotNull();

        assertThatThrownBy(() -> service.ship(orderNo, seller(), new com.msz.trade.pojo.dto.ShipBody("SF2", null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getShippedAt()).isEqualTo(shippedAt);
    }

    @Test
    @DisplayName("Ruling 2 / Ruling 4：条件更新只命中期望旧状态那一行（0 行即不改数据）")
    void conditionalUpdateOnlyAffectsExpectedStatusRow() {
        long buyerId = 5009L;
        String orderNo = service.create(buyerId, "mysql-cas", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);
        LocalDateTime createdAt = orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getCreatedAt();

        assertThat(orderDao.updateStatus(orderId, "PAID", "CLOSED", createdAt)).as("状态不是 PAID → 0 行").isZero();
        assertThat(orderDao.updateStatus(orderId, "PENDING_PAYMENT", "PAID", createdAt)).isEqualTo(1);
        assertThat(orderDao.updateStatus(orderId, "PENDING_PAYMENT", "CLOSED", createdAt))
                .as("状态已变 → 再来一次 0 行").isZero();

        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus()).isEqualTo("PAID");
    }

    @Test
    @DisplayName("Ruling 2：订单落在 202610 月表时按目录逐月定位命中正确表（不靠 ID 内嵌时间戳）")
    void locatesOrderInEarlierMonthTable() {
        long buyerId = 5010L;
        LocalDateTime createdAt = LocalDateTime.of(2026, 10, 5, 8, 0);
        long orderId = 9_100_001L;
        OrderEntity order = orderRow(orderId, buyerId, "OCT-" + orderId, createdAt);
        EscrowEntity escrow = escrowRow(orderId, buyerId, createdAt);
        orderDao.insertWithEscrowAndEvent(order, escrow,
                eventRow(orderId, createdAt));

        assertThat(orderDao.selectByOrderIdOnly(orderId, OCTOBER)).as("上月表命中").isNotNull();
        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER)).as("当月表不该有这单").isNull();

        PayView view = service.pay(OrderNumbers.toApi(orderId), buyer(buyerId));

        assertThat(view.status()).isEqualTo("PAID");
        assertThat(orderDao.selectByOrderIdOnly(orderId, OCTOBER).getStatus()).isEqualTo("PAID");
    }

    @Test
    @DisplayName("Ruling 2：202610 订单取消时，托管也定位到 escrow_202610 并释放（跨月两表路由一致）")
    void cancelsOrderInEarlierMonthTableAndRefundsEscrowInSameMonth() {
        long buyerId = 5011L;
        LocalDateTime createdAt = LocalDateTime.of(2026, 10, 6, 9, 0);
        long orderId = 9_100_002L;
        orderDao.insertWithEscrowAndEvent(
                orderRow(orderId, buyerId, "OCT-" + orderId, createdAt),
                escrowRow(orderId, buyerId, createdAt),
                eventRow(orderId, createdAt));

        var view = service.cancel(OrderNumbers.toApi(orderId), buyer(buyerId));

        assertThat(view.status()).isEqualTo("CLOSED");
        assertThat(orderDao.selectByOrderIdOnly(orderId, OCTOBER).getStatus()).isEqualTo("CLOSED");
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, createdAt).getStatus())
                .as("托管与订单同月表（escrow_202610）").isEqualTo("REFUNDED");
    }

    @Test
    @DisplayName("GAP4 真库事务：托管更新失败（托管行缺失）→ 取消整笔回滚，订单仍 PENDING_PAYMENT、无 CANCELLED 事件")
    void escrowFailureRollsBackOrderStatus() throws Exception {
        long buyerId = 5012L;
        String orderNo = service.create(buyerId, "mysql-rollback", body(ITEM_ID, 1)).orderId();
        long orderId = OrderNumbers.parse(orderNo);
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             PreparedStatement statement = connection.prepareStatement(
                     "DELETE FROM escrow_202611 WHERE order_id = ?")) {
            statement.setLong(1, orderId);
            assertThat(statement.executeUpdate()).isEqualTo(1);
        }

        assertThatThrownBy(() -> service.cancel(orderNo, buyer(buyerId)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.INTERNAL_ERROR));

        assertThat(orderDao.selectByOrderIdOnly(orderId, NOVEMBER).getStatus())
                .as("订单的 CLOSED 必须随托管失败一起回滚").isEqualTo("PENDING_PAYMENT");
        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isZero();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static com.msz.trade.pojo.dto.OrderCreateBody body(String itemId, int qty) {
        return new com.msz.trade.pojo.dto.OrderCreateBody(itemId, qty, null, null);
    }

    private static OrderActor buyer(long buyerId) {
        return new OrderActor(buyerId, "CONSUMER", false);
    }

    private static OrderActor seller() {
        return new OrderActor(SELLER, "MERCHANT", false);
    }

    /** 下单时刻在 2026-11（本机当前月份），故托管月表首日取 11 月。 */
    private static LocalDateTime firstMonthOf(long unusedOrderId) {
        return LocalDateTime.of(2026, 11, 1, 0, 0);
    }

    private static OrderEntity orderRow(long orderId, long buyerId, String idemKey, LocalDateTime createdAt) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus("PENDING_PAYMENT");
        order.setIdemKey(idemKey);
        order.setCreatedAt(createdAt);
        return order;
    }

    private static EscrowEntity escrowRow(long orderId, long buyerId, LocalDateTime createdAt) {
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus("FROZEN");
        escrow.setAmount(new BigDecimal("128.50"));
        escrow.setHash("mysql-seed-hash");
        escrow.setCreatedAt(createdAt);
        return escrow;
    }

    private static OrderEventEntity eventRow(long orderId, LocalDateTime createdAt) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(orderId + 2);
        event.setOrderId(orderId);
        event.setEventType("CREATED");
        event.setActorRole("CONSUMER");
        event.setActorId(5010L);
        event.setOccurredAt(createdAt);
        event.setCreatedAt(createdAt);
        return event;
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
    }

    /** 现造上月表（V1 只建当月）：用于证明按月表目录能命中正确月份。 */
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