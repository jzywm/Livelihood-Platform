package com.msz.trade.application.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.ItemReviewPageView;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.repository.TradeReviewDao;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.concurrent.atomic.AtomicLong;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 7.1 / 7.2 的<b>真库</b>验收（{@code TRADE_IT_MYSQL=true} 门控）。
 *
 * <p><b>为什么必须真库</b>：{@code uk_order_reviewer(order_id, reviewer_id)} 是不是真在 DB 层
 * 挡住第二行、{@code item_id} 冗余列是否真的落库、{@code rating >= 4} 的 SQL 计数与
 * {@code COUNT(*)} 是否同源——只有 MySQL 能证明。库用独立的 {@code trade_review_it}，
 * 不碰 {@code trade} / {@code trade_it} / {@code trade_boot}。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 7.1-7.2：互评与评价聚合（真库 MySQL 3307）")
class ReviewMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_review_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";

    /** V1 只建 202611；本类全部订单落在当月。 */
    private static final LocalDateTime NOVEMBER = LocalDateTime.of(2026, 11, 1, 0, 0);

    private static final AtomicLong ORDER_IDS = new AtomicLong(910_000L);

    private static OrderDao orderDao;
    private static TradeReviewDao tradeReviewDao;
    private static ReviewCommandService commandService;
    private static ItemReviewQueryService queryService;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();

        DriverManagerDataSource dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        var sessionFactory = new TradeDaoSupport(
                configuration.orderMonthlyShardingInterceptor(),
                configuration.escrowMonthlyShardingInterceptor()).factory(dataSource);
        orderDao = new OrderDao(sessionFactory);
        tradeReviewDao = new TradeReviewDao(sessionFactory);

        commandService = com.msz.trade.testsupport.TradeServiceFixture.reviewService(
                orderDao, () -> java.util.List.of(java.time.YearMonth.of(2026, 11)),
                tradeReviewDao, new RecordingCredScorePort(), new SequenceIdGenerator());
        queryService = new ItemReviewQueryService(tradeReviewDao);
    }

    /** 逐用例清空互评表：两个用例共用同一张真实表，避免前一条的评价污染后一条的计数。 */
    @BeforeEach
    void cleanReviews() throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DELETE FROM trade_review");
        }
    }

    @AfterAll
    static void dropDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
        }
    }

    @Test
    @DisplayName("7.1 真库：首次互评落 trade_review（item_id 冗余正确），同方第二次被 uk_order_reviewer 挡下 → 3007")
    void insertsReviewAndRejectsDuplicateAtDatabaseLevel() {
        long orderId = seedCompletedOrder(BUYER);
        String orderNo = OrderNumbers.toApi(orderId);

        String reviewId = commandService.review(orderNo, buyer(), new TradeReviewBody(5, "真库互评", null));

        var row = tradeReviewDao.selectByOrderIdAndReviewer(orderId, BUYER);
        assertThat(row).isNotNull();
        assertThat(row.getReviewId()).isEqualTo(Long.parseLong(reviewId.substring("trev_".length())));
        assertThat(row.getItemId()).as("7.2 聚合所需的 item_id 冗余列").isEqualTo(ITEM_ID);
        assertThat(row.getRevieweeId()).isEqualTo(SELLER);
        assertThat(row.getCreatedAt()).isNotNull();

        assertThatThrownBy(() -> commandService.review(orderNo, buyer(), new TradeReviewBody(4, null, null)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(tradeReviewDao.countByOrderIdAndReviewer(orderId, BUYER)).isEqualTo(1);
    }

    @Test
    @DisplayName("7.2 真库：COUNT(*) 与 rating>=4 的 SQL 计数同源，positiveRate 四位小数；无评价商品回空聚合")
    void aggregatesFromRealTable() {
        long order1 = seedCompletedOrder(BUYER);
        long order2 = seedCompletedOrder(BUYER + 1);
        long order3 = seedCompletedOrder(BUYER + 2);
        long order4 = seedCompletedOrder(BUYER + 3);
        commandService.review(OrderNumbers.toApi(order1), buyer(), new TradeReviewBody(5, "a", null));
        commandService.review(OrderNumbers.toApi(order2), new OrderActor(BUYER + 1, "CONSUMER", true),
                new TradeReviewBody(4, "b", null));
        commandService.review(OrderNumbers.toApi(order3), new OrderActor(BUYER + 2, "CONSUMER", true),
                new TradeReviewBody(3, "c", null));
        commandService.review(OrderNumbers.toApi(order4), new OrderActor(BUYER + 3, "CONSUMER", true),
                new TradeReviewBody(2, "d", null));

        assertThat(tradeReviewDao.countByItemId(ITEM_ID)).isEqualTo(4);
        assertThat(tradeReviewDao.countPositiveByItemId(ITEM_ID)).isEqualTo(2);

        ItemReviewPageView page = queryService.page(ITEM_ID, 1, 20);
        assertThat(page.reviewCount()).isEqualTo(4);
        assertThat(page.total()).isEqualTo(4);
        assertThat(page.positiveRate()).isEqualTo("0.5000");
        assertThat(page.items()).hasSize(4);
        assertThat(page.items()).extracting("rating").containsExactly(2, 3, 4, 5);

        ItemReviewPageView empty = queryService.page("item_no_review_ever", 1, 20);
        assertThat(empty.reviewCount()).isZero();
        assertThat(empty.positiveRate()).isEqualTo("0.0000");
        assertThat(empty.items()).isEmpty();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static long seedCompletedOrder(long buyerId) {
        long orderId = ORDER_IDS.incrementAndGet();
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus("COMPLETED");
        order.setIdemKey("review-it-" + orderId);
        order.setCreatedAt(LocalDateTime.of(2026, 11, 25, 10, 0));
        orderDao.insert(order);
        return orderId;
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
    }
}