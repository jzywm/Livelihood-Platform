package com.msz.trade.application.schedule;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.testsupport.AutoFlowSeeds;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 5.2 / 5.3 / 5.4 的<b>真库</b>验收（{@code TRADE_IT_MYSQL=true} 门控）。
 *
 * <p><b>为什么必须真库</b>：本组的三条断言只有在 MySQL 上才成立——</p>
 * <ol>
 *   <li>阈值确实是 SQL 判的：{@code status = ? AND created_at <= 截止时刻}，
 *       刚创建/刚发货的订单<b>根本不会被扫出来</b>（不是「扫出来再跳过」）；</li>
 *   <li>条件更新的影响行数确实能区分「我推进成功」与「别人已推进」（并发下只有一个实例拿到 1 行）；</li>
 *   <li>状态 + 事件（+ 托管 + {@code accepted_at}）在<b>同一个 SqlSession</b> 里提交，
 *       关单/自动确认之后时间轴不多不少正好一条系统事件，托管恰好被释放一次
 *       （关单 {@code FROZEN → REFUNDED}，自动确认 {@code FROZEN → RELEASED}）。</li>
 * </ol>
 *
 * <p><b>库生命周期</b>：{@code DROP/CREATE DATABASE trade_autoflow_it} + 生产 Flyway 迁移（V1~V4）；
 * 种子订单用「过去的时刻」直接落库（{@code created_at = now - 20m}、{@code shipped_at = now - 49h}），
 * 绕过下单用例——真实下单只会写当前时刻。所有 DAO / SQL 都是生产代码。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 5.2-5.4：履约时效自动流转真库验收（MySQL 3307）")
class OrderAutoFlowMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_autoflow_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final DateTimeFormatter SUFFIX = DateTimeFormatter.ofPattern("yyyyMM");

    /** 默认策略 = spec 默认阈值（15 分钟 / 48 小时 / 单轮 100 行）。 */
    private static final OrderAutoFlowPolicy POLICY = new OrderAutoFlowPolicy(
            Duration.ofMinutes(15), Duration.ofHours(48), 100);

    /**
     * 全类共用号源：{@code SequenceIdGenerator} 每次 new 都从 1001 起号，
     * 若每个用例各造一个，跨用例写系统事件会撞 {@code order_event.PRIMARY}（真库是持久化的）。
     * 生产用雪花，号全局唯一，不存在这个前提。
     */
    private static final SequenceIdGenerator ID_GENERATOR = new SequenceIdGenerator();

    private static DataSource dataSource;
    private static OrderDao orderDao;
    private static EscrowDao escrowDao;
    private static OrderEventDao orderEventDao;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();
        dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        var sessionFactory = new TradeDaoSupport(
                configuration.orderMonthlyShardingInterceptor(),
                configuration.escrowMonthlyShardingInterceptor()).factory(dataSource);
        orderDao = new OrderDao(sessionFactory);
        escrowDao = new EscrowDao(sessionFactory);
        orderEventDao = new OrderEventDao(sessionFactory);
    }

    // ------------------------------------------------------------------
    // 5.2 超时关单
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.2 待支付超 15 分钟：CLOSED + 一条 OPERATOR 系统事件 + 回补出口一次（日志各一次）")
    void closesExpiredPendingPaymentWithOneEventAndOneBackfill() throws SQLException {
        LocalDateTime now = utcNow();
        long orderId = 8_201L;
        long buyerId = 9_201L;
        LocalDateTime createdAt = now.minusMinutes(20);
        ensureMonthTable(createdAt);
        seed(orderId, buyerId, createdAt, "PENDING_PAYMENT", null, "it-close-" + orderId);

        RecordingStockBackfillPort port = new RecordingStockBackfillPort();
        OrderAutoFlowService service = service(new StockBackfillOutlet(port), new RecordingSplitPort());

        AutoFlowReport report;
        try (LogCapture logs = new LogCapture(StockBackfillOutlet.class)) {
            report = service.runOnce(now);
            assertThat(countMessages(logs, "库存回补出口已调用")).as("回补日志恰好一条").isEqualTo(1);
            assertThat(countMessages(logs, "库存回补已触发过，跳过")).as("不存在二次回补").isZero();
        }

        assertThat(report.closedCount()).isEqualTo(1);
        assertThat(report.confirmedCount()).isZero();

        OrderEntity stored = orderDao.selectByOrderIdOnly(orderId, monthStart(createdAt));
        assertThat(stored.getStatus()).isEqualTo("CLOSED");

        List<OrderEventEntity> events = orderEventDao.selectByOrderIdOrderByOccurredAt(orderId);
        assertThat(events).as("CREATED + 一条 CANCELLED（多一条或少一条都算失败）").hasSize(2);
        OrderEventEntity closed = orderEventDao.selectFirstByOrderIdAndEventType(orderId, "CANCELLED");
        assertThat(closed).isNotNull();
        assertThat(closed.getActorRole()).as("系统动作记 OPERATOR").isEqualTo("OPERATOR");
        assertThat(closed.getActorId()).isNull();
        assertThat(closed.getNote()).contains("15 分钟");
        assertThat(closed.getNote().length()).as("note 不超过契约 maxLength 200").isLessThanOrEqualTo(200);

        assertThat(port.callCount()).isEqualTo(1);
        assertThat(port.commands().get(0).orderId()).isEqualTo(orderId);
        assertThat(port.commands().get(0).trigger()).isEqualTo(StockBackfillOutlet.TRIGGER_TIMEOUT_CLOSE);

        // 托管必须一并释放（父裁决 a）：与取消路径同一终态 FROZEN → REFUNDED，
        // 否则账上会留一条永远不解的冻结，和「取消会退钱」自相矛盾。
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, monthStart(createdAt)).getStatus())
                .as("超时关单 = 取消口径：托管 FROZEN → REFUNDED").isEqualTo("REFUNDED");

        // 托管只变更一次：再扫一轮（0 行）不得改回/改动托管，也不得再写事件、再回补
        AutoFlowReport second = service.runOnce(now);
        assertThat(second.changed()).as("第二轮无单可推").isFalse();
        assertThat(escrowDao.selectByOrderId(orderId, buyerId, monthStart(createdAt)).getStatus())
                .as("重跑后托管仍为 REFUNDED（只变更一次）").isEqualTo("REFUNDED");
        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isEqualTo(1);
        assertThat(port.callCount()).isEqualTo(1);
    }

    // ------------------------------------------------------------------
    // 5.3 验收超期自动确认
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.3 待验收超 48h：COMPLETED + 托管 RELEASED + 一条 OPERATOR 系统事件 + 分账一次")
    void confirmsExpiredPendingAcceptanceAndReleasesEscrowOnce() throws SQLException {
        LocalDateTime now = utcNow();
        long orderId = 8_211L;
        long buyerId = 9_211L;
        LocalDateTime createdAt = now.minusHours(50);
        LocalDateTime shippedAt = now.minusHours(49);
        ensureMonthTable(createdAt);
        seed(orderId, buyerId, createdAt, "PENDING_ACCEPTANCE", shippedAt, "it-confirm-" + orderId);

        RecordingSplitPort splitPort = new RecordingSplitPort();
        RecordingStockBackfillPort backfillPort = new RecordingStockBackfillPort();
        OrderAutoFlowService service = service(new StockBackfillOutlet(backfillPort), splitPort);

        AutoFlowReport report = service.runOnce(now);

        assertThat(report.confirmedCount()).isEqualTo(1);
        assertThat(report.closedCount()).isZero();

        OrderEntity stored = orderDao.selectByOrderIdOnly(orderId, monthStart(createdAt));
        assertThat(stored.getStatus()).isEqualTo("COMPLETED");
        assertThat(stored.getAcceptedAt()).as("系统动作落 accepted_at").isEqualTo(now);

        EscrowEntity escrow = escrowDao.selectByOrderId(orderId, buyerId, monthStart(createdAt));
        assertThat(escrow.getStatus()).as("放款：托管 FROZEN → RELEASED").isEqualTo("RELEASED");

        List<OrderEventEntity> events = orderEventDao.selectByOrderIdOrderByOccurredAt(orderId);
        assertThat(events).as("CREATED + 一条 ACCEPTED").hasSize(2);
        OrderEventEntity accepted = orderEventDao.selectFirstByOrderIdAndEventType(orderId, "ACCEPTED");
        assertThat(accepted).isNotNull();
        assertThat(accepted.getActorRole()).isEqualTo("OPERATOR");
        assertThat(accepted.getActorId()).isNull();
        assertThat(accepted.getNote()).contains("48 小时").contains("放款");

        assertThat(splitPort.commands()).as("分账出口恰好一次").hasSize(1);
        assertThat(splitPort.commands().get(0).orderId()).isEqualTo("O-" + orderId);
        assertThat(splitPort.commands().get(0).goodsAmount())
                .isEqualByComparingTo(AutoFlowSeeds.expectedGoodsAmount());
        assertThat(splitPort.commands().get(0).feeAmount())
                .isEqualByComparingTo(AutoFlowSeeds.expectedFeeAmount());
        assertThat(backfillPort.callCount()).as("自动确认不回补库存").isZero();
    }

    // ------------------------------------------------------------------
    // 5.4 不误伤与幂等
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.4 边界不误伤：刚创建（5 分钟）与刚进入待验收（shipped_at = now-10m）都不被推进")
    void freshOrdersAreNotTouched() throws SQLException {
        LocalDateTime now = utcNow();
        long freshPayOrder = 8_221L;
        long freshAcceptOrder = 8_222L;
        LocalDateTime payCreatedAt = now.minusMinutes(5);
        LocalDateTime acceptCreatedAt = now.minusDays(3);
        ensureMonthTable(payCreatedAt);
        seed(freshPayOrder, 9_221L, payCreatedAt, "PENDING_PAYMENT", null, "it-fresh-pay");
        seed(freshAcceptOrder, 9_222L, acceptCreatedAt, "PENDING_ACCEPTANCE", now.minusMinutes(10),
                "it-fresh-accept");

        RecordingSplitPort splitPort = new RecordingSplitPort();
        RecordingStockBackfillPort backfillPort = new RecordingStockBackfillPort();
        OrderAutoFlowService service = service(new StockBackfillOutlet(backfillPort), splitPort);

        AutoFlowReport report = service.runOnce(now);

        assertThat(report.changed()).as("没有任何订单该被推进").isFalse();
        assertThat(orderDao.selectByOrderIdOnly(freshPayOrder, monthStart(payCreatedAt)).getStatus())
                .isEqualTo("PENDING_PAYMENT");
        assertThat(orderDao.selectByOrderIdOnly(freshAcceptOrder, monthStart(acceptCreatedAt)).getStatus())
                .isEqualTo("PENDING_ACCEPTANCE");
        assertThat(escrowDao.selectByOrderId(freshAcceptOrder, 9_222L, monthStart(acceptCreatedAt)).getStatus())
                .as("托管保持 FROZEN").isEqualTo("FROZEN");
        assertThat(orderEventDao.countByOrderIdAndEventType(freshPayOrder, "CANCELLED")).isZero();
        assertThat(orderEventDao.countByOrderIdAndEventType(freshAcceptOrder, "ACCEPTED")).isZero();
        assertThat(backfillPort.callCount()).isZero();
        assertThat(splitPort.commands()).isEmpty();
    }

    @Test
    @DisplayName("5.4 两实例并发扫到同一过期订单：只推进一次、只写一条事件、只回补一次")
    void twoInstancesAdvanceTheSameOrderOnlyOnce() throws Exception {
        LocalDateTime now = utcNow();
        long orderId = 8_231L;
        LocalDateTime createdAt = now.minusMinutes(30);
        ensureMonthTable(createdAt);
        seed(orderId, 9_231L, createdAt, "PENDING_PAYMENT", null, "it-race-" + orderId);

        RecordingStockBackfillPort portA = new RecordingStockBackfillPort();
        RecordingStockBackfillPort portB = new RecordingStockBackfillPort();
        OrderAutoFlowService instanceA = service(new StockBackfillOutlet(portA), new RecordingSplitPort());
        OrderAutoFlowService instanceB = service(new StockBackfillOutlet(portB), new RecordingSplitPort());

        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger closed = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (OrderAutoFlowService instance : List.of(instanceA, instanceB)) {
            Thread thread = new Thread(() -> {
                try {
                    start.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                closed.addAndGet(instance.runOnce(now).closedCount());
            });
            threads.add(thread);
            thread.start();
        }
        start.countDown();
        for (Thread thread : threads) {
            thread.join(TimeUnit.SECONDS.toMillis(20));
            assertThat(thread.isAlive()).as("扫描不得长时间阻塞").isFalse();
        }

        assertThat(closed.get()).as("两个实例合计只推进一次（另一个条件更新 0 行）").isEqualTo(1);
        assertThat(orderDao.selectByOrderIdOnly(orderId, monthStart(createdAt)).getStatus()).isEqualTo("CLOSED");
        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).as("只一条系统事件").isEqualTo(1);
        assertThat(portA.callCount() + portB.callCount()).as("回补合计只一次").isEqualTo(1);
    }

    @Test
    @DisplayName("5.4 重复扫描幂等：第二轮 0 行且不再写事件/不再回补")
    void secondScanIsNoOp() throws SQLException {
        LocalDateTime now = utcNow();
        long orderId = 8_241L;
        LocalDateTime createdAt = now.minusMinutes(40);
        ensureMonthTable(createdAt);
        seed(orderId, 9_241L, createdAt, "PENDING_PAYMENT", null, "it-idem-" + orderId);

        RecordingStockBackfillPort port = new RecordingStockBackfillPort();
        OrderAutoFlowService service = service(new StockBackfillOutlet(port), new RecordingSplitPort());

        assertThat(service.runOnce(now).closedCount()).isEqualTo(1);
        assertThat(service.runOnce(now).changed()).isFalse();

        assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isEqualTo(1);
        assertThat(port.callCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("5.1/5.4 单轮扫描受 LIMIT 约束：batchSize=1 时两条过期订单分两轮关掉")
    void scanHonoursBatchSize() throws SQLException {
        LocalDateTime now = utcNow();
        LocalDateTime createdAt = now.minusMinutes(50);
        ensureMonthTable(createdAt);
        seed(8_251L, 9_251L, createdAt, "PENDING_PAYMENT", null, "it-batch-1");
        seed(8_252L, 9_252L, now.minusMinutes(45), "PENDING_PAYMENT", null, "it-batch-2");

        OrderAutoFlowService service = service(new StockBackfillOutlet(new RecordingStockBackfillPort()),
                new RecordingSplitPort(), new OrderAutoFlowPolicy(Duration.ofMinutes(15),
                        Duration.ofHours(48), 1));

        assertThat(service.runOnce(now).closedCount()).as("单轮最多 1 行（LIMIT）").isEqualTo(1);
        assertThat(service.runOnce(now).closedCount()).isEqualTo(1);
        assertThat(service.runOnce(now).changed()).as("两条都已关掉").isFalse();
        assertThat(orderDao.selectByOrderIdOnly(8_251L, monthStart(createdAt)).getStatus()).isEqualTo("CLOSED");
        assertThat(orderDao.selectByOrderIdOnly(8_252L, monthStart(createdAt)).getStatus()).isEqualTo("CLOSED");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static OrderAutoFlowService service(StockBackfillOutlet outlet, RecordingSplitPort splitPort) {
        return service(outlet, splitPort, POLICY);
    }

    private static OrderAutoFlowService service(StockBackfillOutlet outlet, RecordingSplitPort splitPort,
                                                OrderAutoFlowPolicy policy) {
        return new OrderAutoFlowService(orderDao, new MonthCatalogOfExistingTables(), splitPort, outlet,
                ID_GENERATOR, policy);
    }

    private static void seed(long orderId, long buyerId, LocalDateTime createdAt, String status,
                             LocalDateTime shippedAt, String idemKey) {
        OrderEntity order = AutoFlowSeeds.order(orderId, buyerId, createdAt, status, shippedAt, idemKey);
        EscrowEntity escrow = AutoFlowSeeds.escrow(orderId + 1, orderId, buyerId, createdAt, "FROZEN");
        orderDao.insertWithEscrowAndEvent(order, escrow,
                AutoFlowSeeds.createdEvent(orderId + 2, orderId, buyerId, createdAt));
    }

    private static LocalDateTime monthStart(LocalDateTime createdAt) {
        return YearMonth.from(createdAt).atDay(1).atStartOfDay();
    }

    private static LocalDateTime utcNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }

    private static long countMessages(LogCapture logs, String text) {
        return logs.events().stream()
                .filter(event -> event.getFormattedMessage() != null)
                .filter(event -> event.getFormattedMessage().contains(text))
                .count();
    }

    /**
     * 现造「当前 UTC 月」的订单/托管月表（V1 只建编写当月 {@code 202611}）：用例的种子时刻是
     * 「相对现在」，若跑在别的月份，月表会不存在。建表方式与既有用例一致
     * （{@code CREATE TABLE ... LIKE order_202611}，自动继承 V2 的收货信息三列）。
     */
    private static void ensureMonthTable(LocalDateTime createdAt) throws SQLException {
        String suffix = YearMonth.from(createdAt).format(SUFFIX);
        String orderTable = "order_" + suffix;
        String escrowTable = "escrow_" + suffix;
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            if (!tableExists(connection, "order_202611") || tableExists(connection, orderTable)) {
                return;
            }
            statement.execute("CREATE TABLE " + orderTable + " LIKE order_202611");
            statement.execute("CREATE TABLE " + escrowTable + " LIKE escrow_202611");
        }
    }

    private static boolean tableExists(Connection connection, String table) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = ?")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            try (ResultSet resultSet = statement.executeQuery()) {
                return resultSet.next() && resultSet.getInt(1) > 0;
            }
        }
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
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

    /**
     * 月表目录：与生产 {@code OrderMonthCatalog} 同口径（读 {@code information_schema} 的
     * {@code order_YYYYMM}），但每次现查、不缓存——用例里现造的月表必须立刻可见。
     *
     * <p>不复用生产实现是为了「用例自证」：扫描到底按不按月表逐月走，由这段独立实现给出候选，
     * 而不是让被测代码自己决定看哪几张表。</p>
     */
    private static final class MonthCatalogOfExistingTables
            implements com.msz.trade.application.order.OrderMonthLocator {

        @Override
        public List<YearMonth> orderMonths() {
            List<YearMonth> months = new ArrayList<>();
            try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
                 PreparedStatement statement = connection.prepareStatement(
                         "SELECT table_name FROM information_schema.tables "
                                 + "WHERE table_schema = ? AND table_name REGEXP '^order_[0-9]{6}$' "
                                 + "ORDER BY table_name")) {
                statement.setString(1, DATABASE);
                try (ResultSet resultSet = statement.executeQuery()) {
                    while (resultSet.next()) {
                        String table = resultSet.getString(1);
                        months.add(YearMonth.parse(table.substring("order_".length()),
                                DateTimeFormatter.ofPattern("yyyyMM")));
                    }
                }
            } catch (SQLException e) {
                throw new IllegalStateException("读取月表目录失败（用例基座）", e);
            }
            return months;
        }
    }
}