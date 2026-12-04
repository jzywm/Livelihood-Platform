package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.repository.JdbcWriteIdempotencyStore;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.repository.WriteIdempotencyMapper;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 4.1 / 4.2 / Ruling G12 的真库验收：<b>无 Redis</b> 环境下，幂等记录由数据库承载，
 * 「同键重放返回首次结果」「重放不重复写事件」「重放不重复评价」三条必须真跑通过。
 *
 * <p><b>环境</b>：本机 MySQL 8.0.35（{@code 127.0.0.1:3307}，root 空口令），设
 * {@code TRADE_IT_MYSQL=true} 启用。每次运行重建独立库 {@code trade_it_write_idem} 并跑
 * 生产迁移（V1 + V2 + V3），幂等表是真实的 {@code trade_write_idempotency}；
 * 订单/托管/事件/评价用内存替身（本类只验证幂等存储的真实语义）。</p>
 *
 * <p><b>Redis 不参与</b>：本机 6379 不通，测试与生产实现都不依赖它——正确性来自数据库主键与
 * 条件更新。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
class WriteIdempotencyMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");

    private static final String DATABASE = System.getProperty("trade.it.database", "trade_it_write_idem");

    private static final String USER = System.getProperty("trade.it.user", "root");

    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");

    private static final long BUYER = 1001L;

    private static final long SELLER = 2001L;

    private static final String ITEM_ID = "item_20260901001";

    private static final String KEY = "mysql-idem-key-1";

    private static SqlSessionFactory sessionFactory;

    private static IdempotencyStore store;

    private InMemoryTradeDb db;

    private OrderCommandService service;

    private ReviewCommandService reviewService;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        MonthlyShardingInterceptor orderInterceptor = configuration.orderMonthlyShardingInterceptor();
        MonthlyShardingInterceptor escrowInterceptor = configuration.escrowMonthlyShardingInterceptor();
        sessionFactory = new TradeDaoSupport(orderInterceptor, escrowInterceptor)
                .factory(new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD));
        store = new JdbcWriteIdempotencyStore(sessionFactory);
    }

    @BeforeEach
    void cleanTables() throws SQLException {
        execute("DELETE FROM trade_write_idempotency");
        db = new InMemoryTradeDb();
        OrderWriteIdempotency writeIdempotency = new OrderWriteIdempotency(store);
        SequenceIdGenerator idGenerator = new SequenceIdGenerator();
        service = new OrderCommandService(
                db.orderDao(), db.orderEventDao(),
                new StubProdItemPort().put(new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）",
                        new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资")),
                new FailingDeliveryPort(), new FailingSplitPort(), new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                new FakeOrderIdempotencyGuard(), db, idGenerator, new HashChainService(),
                new StubSellerAccountPort().bind("s_" + SELLER, SELLER),
                new StockBackfillOutlet(new RecordingStockBackfillPort()),
                writeIdempotency, FEE_RATE);
        reviewService = new ReviewCommandService(db.orderDao(), db, db.tradeReviewDao(),
                new RecordingCredScorePort(), idGenerator, writeIdempotency);
    }

    @Test
    @DisplayName("G12 无 Redis：取消同键重放 → 返回首次结果，时间轴只一条 CANCELLED，记录 DONE")
    void cancelReplayReturnsFirstResultFromDatabase() throws SQLException {
        String orderNo = newOrderNo("mysql-cancel");
        long orderId = OrderNumbers.parse(orderNo);

        OrderView first = service.cancel(orderNo, buyer(), KEY);
        OrderView replay = service.cancel(orderNo, buyer(), KEY);

        assertThat(replay).isEqualTo(first);
        assertThat(first.status()).isEqualTo("CLOSED");
        assertThat(db.eventsOf(orderId)).filteredOn(e -> "CANCELLED".equals(e.getEventType())).hasSize(1);
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
        assertThat(idempotencyRowCount()).isEqualTo(1);
        assertRowState("DONE");
    }

    @Test
    @DisplayName("G12 无 Redis：验收同键重放 → 返回首次结果，时间轴只一条 ACCEPTED，托管只释放一次")
    void acceptReplayReturnsFirstResultFromDatabase() throws SQLException {
        OrderEntity order = seed("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        AcceptResultView first = service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null), KEY);
        AcceptResultView replay = service.accept(orderNo, mfaBuyer(), new AcceptBody("ACCEPTED", null, null), KEY);

        assertThat(replay).isEqualTo(first);
        assertThat(db.eventsOf(order.getOrderId()))
                .filteredOn(e -> "ACCEPTED".equals(e.getEventType())).hasSize(1);
        assertThat(db.eventsOf(order.getOrderId())).hasSize(1);
        assertThat(db.selectEscrow(order.getOrderId()).getStatus()).isEqualTo("RELEASED");
        assertRowState("DONE");
    }

    @Test
    @DisplayName("G12 无 Redis：互评同键连跑 5 次 → 同一 reviewId、评价行仍 1 条")
    void reviewReplayKeepsSingleRowFromDatabase() {
        OrderEntity order = seed("COMPLETED");
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        String first = reviewService.review(orderNo, buyer(), new TradeReviewBody(5, "真库幂等", null), KEY);
        for (int i = 0; i < 4; i++) {
            assertThat(reviewService.review(orderNo, buyer(), new TradeReviewBody(5, "真库幂等", null), KEY))
                    .isEqualTo(first);
        }

        assertThat(db.reviewCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("G12 同键并发已有 IN_PROGRESS 记录 → 409 + 3008（不重复执行）")
    void inProgressRecordReturns3008() throws SQLException {
        String orderNo = newOrderNo("mysql-in-progress");
        long orderId = OrderNumbers.parse(orderNo);
        String scopedKey = orderId + ":cancel:" + KEY;
        assertThat(store.claim(IdempotencyRecord.pending(scopedKey, "cancel"), 3_600L)).isTrue();

        assertThatThrownBy(() -> service.cancel(orderNo, buyer(), KEY))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.selectOrder(orderId).getStatus()).as("IN_PROGRESS 期间不得执行第二次").isEqualTo("PENDING_PAYMENT");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private String newOrderNo(String idemKey) {
        return service.create(BUYER, idemKey, new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                "河北省石家庄市裕华区 XX 路 88 号", null, null)).orderId();
    }

    private OrderEntity seed(String status) {
        long orderId = 920_000L + db.orderCount();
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
        order.setIdemKey("mysql-seed-" + orderId);
        order.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 0));
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 700_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("mysql-seed-hash");
        escrow.setCreatedAt(order.getCreatedAt());
        db.seed(order, escrow);
        return order;
    }


    private void assertRowState(String expected) throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement();
             ResultSet resultSet = statement.executeQuery(
                     "SELECT state FROM trade_write_idempotency LIMIT 1")) {
            assertThat(resultSet.next()).isTrue();
            assertThat(resultSet.getString(1)).isEqualTo(expected);
        }
    }

    private static long idempotencyRowCount() throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement();
             ResultSet resultSet = statement.executeQuery("SELECT COUNT(*) FROM trade_write_idempotency")) {
            assertThat(resultSet.next()).isTrue();
            return resultSet.getLong(1);
        }
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
    }

    private static void execute(String sql) throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", false);
    }

    private static OrderActor mfaBuyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }
}