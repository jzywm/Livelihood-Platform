package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.infrastructure.sharding.OrderMonthCatalog;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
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
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 3.4 的<b>真库</b>并发验收（{@code TRADE_IT_MYSQL=true} 门控）：同一订单 {@code pay} 与
 * {@code cancel} 并发，连跑 20 轮，每轮恰一个成功、另一个 {@code 422 + 3007}，
 * 且最终「订单状态 ↔ 托管状态」一致。
 *
 * <p><b>为什么必须真库</b>：「只允许一个成功」的保证来自 MySQL 行锁 + 条件更新
 * （{@code UPDATE ... WHERE status = 期望旧值}），不是 JVM 锁。生产代码里没有
 * {@code synchronized}——多实例部署下 JVM 锁无效，本用例正是用来钉住这件事。</p>
 *
 * <p>库 {@code trade_conc_it} 每次运行重建，与 {@code OrderCommandMysqlTest}（trade_order_it）、
 * {@code TradeDataMysqlTest}（trade_it）、{@code TradeApplicationMysqlTest}（trade_boot）互不干扰。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 3.4：pay 与 cancel 真库并发（20 轮）")
class OrderConcurrencyMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_conc_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");
    private static final String ITEM_ID = "item_20260901001";
    private static final long SELLER = 2001L;
    private static final int ROUNDS = 20;
    private static final LocalDateTime CREATED_AT = LocalDateTime.of(2026, 11, 1, 0, 0);

    private static DataSource dataSource;
    private static OrderDao orderDao;
    private static EscrowDao escrowDao;
    private static OrderEventDao orderEventDao;
    private static OrderCommandService service;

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

        StubProdItemPort prodItems = new StubProdItemPort().put(new ProdItemInfo(
                ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
        service = com.msz.trade.testsupport.TradeServiceFixture.service(
                orderDao, orderEventDao, prodItems,
                new RecordingDeliveryPort(), new RecordingSplitPort(), new RecordingProfileEventPort(),
                new FakeOrderIdempotencyGuard(true), new OrderMonthCatalog(dataSource, 1L),
                new SequenceIdGenerator(), new HashChainService(), new BigDecimal("0.01"));
    }

    @AfterAll
    static void cleanup() throws SQLException {
        // 库本身保留（与既有 IT 类一致，不清理会跨类影响其他库；这里是独立库，可重复运行）
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
        }
    }

    @Test
    @DisplayName("20 轮 pay/cancel 并发：1 胜 1 败(3007)，CLOSED↔REFUNDED 或 PAID↔FROZEN")
    void concurrentPayAndCancelAllowOnlyOneWinnerOver20Rounds() throws Exception {
        List<String> winners = new ArrayList<>();
        for (int round = 1; round <= ROUNDS; round++) {
            long orderId = 8_000_000L + round;
            long buyerId = 600_000L + round;
            seedOrder(orderId, buyerId);

            CyclicBarrier barrier = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            Outcome pay;
            Outcome cancel;
            try {
                Future<Outcome> payFuture = pool.submit(payTask(barrier, orderId, buyerId));
                Future<Outcome> cancelFuture = pool.submit(cancelTask(barrier, orderId, buyerId));
                pay = payFuture.get(15, TimeUnit.SECONDS);
                cancel = cancelFuture.get(15, TimeUnit.SECONDS);
            } finally {
                pool.shutdownNow();
            }

            int successCount = (pay.success() ? 1 : 0) + (cancel.success() ? 1 : 0);
            assertThat(successCount).as("第 %d 轮：pay/cancel 只能有一个成功", round).isEqualTo(1);
            Outcome loser = pay.success() ? cancel : pay;
            assertThat(loser.code()).as("第 %d 轮：失败方必须是 3007", round)
                    .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);

            String orderStatus = orderDao.selectByOrderIdOnly(orderId, CREATED_AT).getStatus();
            String escrowStatus = escrowDao.selectByOrderId(orderId, buyerId, CREATED_AT).getStatus();
            if (pay.success()) {
                winners.add("PAY");
                assertThat(orderStatus).isEqualTo("PAID");
                assertThat(escrowStatus).isEqualTo("FROZEN");
                assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "PAID")).isEqualTo(1);
                assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isZero();
            } else {
                winners.add("CANCEL");
                assertThat(orderStatus).isEqualTo("CLOSED");
                assertThat(escrowStatus).isEqualTo("REFUNDED");
                assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "CANCELLED")).isEqualTo(1);
                assertThat(orderEventDao.countByOrderIdAndEventType(orderId, "PAID")).isZero();
            }
        }
        assertThat(winners).hasSize(ROUNDS);
    }

    private record Outcome(boolean success, int code) {
    }

    private static Callable<Outcome> payTask(CyclicBarrier barrier, long orderId, long buyerId) {
        return () -> {
            barrier.await(10, TimeUnit.SECONDS);
            try {
                service.pay(OrderNumbers.toApi(orderId), new OrderActor(buyerId, "CONSUMER", false));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> cancelTask(CyclicBarrier barrier, long orderId, long buyerId) {
        return () -> {
            barrier.await(10, TimeUnit.SECONDS);
            try {
                service.cancel(OrderNumbers.toApi(orderId), new OrderActor(buyerId, "CONSUMER", false));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    /** 直接落一行待支付订单 + FROZEN 托管 + CREATED 事件（不经过下单用例，聚焦并发点）。 */
    private static void seedOrder(long orderId, long buyerId) {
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
        order.setIdemKey("conc-" + orderId);
        order.setCreatedAt(CREATED_AT);

        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 500_000);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("conc-hash-" + orderId);
        escrow.setCreatedAt(CREATED_AT);

        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(orderId + 900_000);
        event.setOrderId(orderId);
        event.setEventType("CREATED");
        event.setActorRole("CONSUMER");
        event.setActorId(buyerId);
        event.setOccurredAt(CREATED_AT);
        event.setCreatedAt(CREATED_AT);

        orderDao.insertWithEscrowAndEvent(order, escrow, event);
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
}