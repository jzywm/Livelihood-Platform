package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.msz.common.api.ErrorCode;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.sql.DataSource;
import org.apache.ibatis.exceptions.PersistenceException;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 2.1 / 2.2 / 2.3 的真实 MySQL 集成验收（父 agent Ruling 6）。
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（root 空口令）。设 {@code TRADE_IT_MYSQL=true} 启用；
 * 连接可用系统属性覆盖：{@code -Dtrade.it.host=127.0.0.1:3307 -Dtrade.it.database=trade_it
 * -Dtrade.it.user=root -Dtrade.it.password=}。</p>
 *
 * <p><b>库生命周期</b>：{@link BeforeAll} 先 {@code DROP DATABASE IF EXISTS trade_it} +
 * {@code CREATE DATABASE}，再用<b>生产迁移脚本</b> {@code classpath:db/migration} 跑 Flyway ——
 * 因此每次运行都是「空库 + V1」，不污染其他库（{@code trade} 库留给 G1 起服验证）。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ol>
 *   <li>{@code flywayMigrationCreatesExactlyFourBusinessTablesAndRequiredKeys}——SHOW TABLES 排除
 *       {@code flyway_schema_history} 后为业务表 4 张 + 基础设施表 2 张
 *       （V2 的 {@code scheduled_task_lease}、V3 的 {@code trade_write_idempotency}），且
 *       {@code uk_idem} / {@code uk_order} / {@code uk_order_reviewer} / {@code idx_order_time} /
 *       {@code idx_item_created}（trade_review 的 schema 增补列）存在（任务 2.1）；</li>
 *   <li>{@code sameMonthInsertLandsInOrder202611} / {@code crossMonthInsertLandsInOrder202610} /
 *       {@code missingCreatedAtIsRejectedWith1003AndWritesNoRow}——按月路由三条用例（任务 2.2）；
 *       跨月表在用例内 {@code CREATE TABLE order_202610 LIKE order_202611} 现造、用例末尾删除；</li>
 *   <li>{@code amountRoundTripKeepsDecimal18_2Precision}——{@code decimal(18,2)} 读回仍是
 *       {@link BigDecimal} 且 {@code toPlainString()} 精度不被吞（任务 2.3 / Ruling 4）。</li>
 * </ol>
 *
 * <p>物理月表固定为编写当月 2026-11（Ruling 1），故时间字面量也固定；换月须按新月份补迁移
 * （见 er.md §5.2 的按月口径）。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class TradeDataMysqlTest {

    /** 本地 MySQL（docker compose 映射 3307）；可用 {@code -Dtrade.it.host} 覆盖。 */
    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");

    /** 集成测试专用库（每次运行重建）；可用 {@code -Dtrade.it.database} 覆盖。 */
    private static final String DATABASE = System.getProperty("trade.it.database", "trade_it");

    private static final String USER = System.getProperty("trade.it.user", "root");

    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    /** 编写当月（Ruling 1）：V1 只建 202611 的 order / escrow 月表。 */
    private static final String CURRENT_MONTH = "202611";

    /** 跨月用例现造的上一月表（teardown 删除）。 */
    private static final String PREVIOUS_MONTH = "202610";

    private static DataSource dataSource;

    private static OrderDao orderDao;

    private static EscrowDao escrowDao;

    private static TradeReviewDao tradeReviewDao;

    private static OrderEventDao orderEventDao;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();

        dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();

        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        MonthlyShardingInterceptor orderInterceptor = configuration.orderMonthlyShardingInterceptor();
        MonthlyShardingInterceptor escrowInterceptor = configuration.escrowMonthlyShardingInterceptor();
        var sessionFactory = new TradeDaoSupport(orderInterceptor, escrowInterceptor).factory(dataSource);
        orderDao = new OrderDao(sessionFactory);
        escrowDao = new EscrowDao(sessionFactory);
        tradeReviewDao = new TradeReviewDao(sessionFactory);
        orderEventDao = new OrderEventDao(sessionFactory);
    }

    @Test
    @Order(1)
    @DisplayName("任务 2.1：Flyway 后 SHOW TABLES（排除 flyway_schema_history）为业务表 4 张 + 基础设施表 2 张"
            + "（scheduled_task_lease / trade_write_idempotency），uk_idem / uk_order / uk_order_reviewer / "
            + "idx_order_time 全部存在")
    void flywayMigrationCreatesExactlyFourBusinessTablesAndRequiredKeys() throws SQLException {
        List<String> allTables = tables();
        assertThat(allTables).as("迁移历史表由 Flyway 自己维护，不计入业务表").contains("flyway_schema_history");

        List<String> infrastructureTables = allTables.stream()
                .filter(table -> "scheduled_task_lease".equals(table) || "trade_write_idempotency".equals(table))
                .sorted()
                .toList();
        assertThat(infrastructureTables)
                .as("基础设施表 2 张：V2 调度租约 + V3 写操作幂等")
                .containsExactly("scheduled_task_lease", "trade_write_idempotency");

        List<String> businessTables = allTables.stream()
                .filter(table -> !"flyway_schema_history".equals(table))
                .filter(table -> !infrastructureTables.contains(table))
                .sorted()
                .toList();
        assertThat(businessTables)
                .as("Ruling 1：当前月两张月表 + 两张单表，共 4 张，不预建未来月表")
                .containsExactly("escrow_" + CURRENT_MONTH, "order_" + CURRENT_MONTH, "order_event",
                        "trade_review");

        Map<String, IndexInfo> orderIndexes = indexes("order_" + CURRENT_MONTH);
        assertThat(orderIndexes.get("uk_idem").columns()).as("uk_idem(buyer_id, idem_key)")
                .containsExactly("buyer_id", "idem_key");
        assertThat(orderIndexes.get("uk_idem").unique()).isTrue();
        assertThat(orderIndexes).containsKeys("idx_buyer_created", "idx_seller_created", "idx_status_created");
        assertThat(orderIndexes.get("idx_buyer_created").columns()).containsExactly("buyer_id", "created_at");

        Map<String, IndexInfo> escrowIndexes = indexes("escrow_" + CURRENT_MONTH);
        assertThat(escrowIndexes.get("uk_order").columns()).as("uk_order(escrow.order_id)")
                .containsExactly("order_id");
        assertThat(escrowIndexes.get("uk_order").unique()).isTrue();
        assertThat(escrowIndexes).containsKeys("uk_channel_order_no", "idx_buyer_created");

        Map<String, IndexInfo> reviewIndexes = indexes("trade_review");
        assertThat(reviewIndexes.get("uk_order_reviewer").columns())
                .as("uk_order_reviewer(order_id, reviewer_id)")
                .containsExactly("order_id", "reviewer_id");
        assertThat(reviewIndexes.get("uk_order_reviewer").unique()).isTrue();
        assertThat(reviewIndexes).containsKeys("idx_order", "idx_reviewee");
        assertThat(reviewIndexes.get("idx_item_created").columns())
                .as("schema 增补：idx_item_created(item_id, created_at)，7.2 商品维度评价聚合")
                .containsExactly("item_id", "created_at");
        assertThat(reviewIndexes.get("idx_item_created").unique()).isFalse();

        Map<String, IndexInfo> eventIndexes = indexes("order_event");
        assertThat(eventIndexes.get("idx_order_time").columns()).as("idx_order_time(order_id, occurred_at)")
                .containsExactly("order_id", "occurred_at");
        assertThat(eventIndexes.get("idx_order_time").unique()).isFalse();
    }

    @Test
    @Order(2)
    @DisplayName("任务 2.2 同月落表：created_at=2026-11-15T08:00 → 行落在 order_202611")
    void sameMonthInsertLandsInOrder202611() throws SQLException {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 15, 8, 0, 0);

        OrderEntity order = order(orderId, buyerId, createdAt, new BigDecimal("12.30"));
        assertThat(orderDao.insert(order)).isEqualTo(1);

        assertThat(countRows("order_" + CURRENT_MONTH, orderId)).as("同月必须落在 order_202611").isEqualTo(1);
        OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(stored).isNotNull();
        assertThat(stored.getBuyerId()).isEqualTo(buyerId);
        assertThat(stored.getStatus()).isEqualTo("PENDING_PAYMENT");
    }

    @Test
    @Order(3)
    @DisplayName("任务 2.2 跨月分别落表：created_at=2026-10-31T23:59:59.999 → order_202610（现造表），"
            + "order_202611 不新增该订单")
    void crossMonthInsertLandsInOrder202610() throws SQLException {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 10, 31, 23, 59, 59, 999_000_000);

        execute("CREATE TABLE order_" + PREVIOUS_MONTH + " LIKE order_" + CURRENT_MONTH);
        try {
            assertThat(orderDao.insert(order(orderId, buyerId, createdAt, new BigDecimal("20.00")))).isEqualTo(1);

            assertThat(countRows("order_" + PREVIOUS_MONTH, orderId)).as("跨月必须落在 order_202610").isEqualTo(1);
            assertThat(countRows("order_" + CURRENT_MONTH, orderId)).as("同月表不得出现该订单").isZero();

            OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
            assertThat(stored).isNotNull();
            assertThat(stored.getCreatedAt()).as("DATETIME(3) 毫秒精度往返").isEqualTo(createdAt);
        } finally {
            execute("DROP TABLE IF EXISTS order_" + PREVIOUS_MONTH);
        }
    }

    @Test
    @Order(4)
    @DisplayName("任务 2.2 缺 created_at：抛 1003 且 order_202611 行数不变（不落库）")
    void missingCreatedAtIsRejectedWith1003AndWritesNoRow() throws SQLException {
        long rowsBefore = totalRows("order_" + CURRENT_MONTH);

        TradeBusinessException e = assertThrows(TradeBusinessException.class,
                () -> orderDao.insert(order(uniqueId(), uniqueId(), null, new BigDecimal("30.00"))));

        assertThat(e.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(totalRows("order_" + CURRENT_MONTH))
                .as("1003 发生在开 session 之前，行数必须一行不变")
                .isEqualTo(rowsBefore);
    }

    @Test
    @Order(5)
    @DisplayName("任务 2.3 decimal(18,2) 往返：total_amount=12.30、fee_rate=0.0125、escrow.amount=12.30 "
            + "读回仍是 BigDecimal，toPlainString 精度不被吞")
    void amountRoundTripKeepsDecimal18_2Precision() throws SQLException {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        long escrowId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 30, 0);

        orderDao.insert(order(orderId, buyerId, createdAt, new BigDecimal("12.30")));
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(escrowId);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus("FROZEN");
        escrow.setAmount(new BigDecimal("12.30"));
        escrow.setChannelOrderNo("ch_" + escrowId);
        escrow.setHash("hash-" + escrowId);
        escrow.setCreatedAt(createdAt);
        assertThat(escrowDao.insert(escrow)).isEqualTo(1);

        OrderEntity storedOrder = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(storedOrder).isNotNull();
        assertThat(storedOrder.getTotalAmount())
                .as("金额字段必须是 BigDecimal（不得被转成 double）")
                .isInstanceOf(BigDecimal.class);
        assertThat(storedOrder.getTotalAmount().toPlainString())
                .as("decimal(18,2) 的 12.30 不得变成 12.3")
                .isEqualTo("12.30");
        assertThat(storedOrder.getFeeRate()).isInstanceOf(BigDecimal.class);
        assertThat(storedOrder.getFeeRate().toPlainString())
                .as("decimal(6,4) 的 0.0125 原样保留")
                .isEqualTo("0.0125");

        EscrowEntity storedEscrow = escrowDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(storedEscrow).isNotNull();
        assertThat(storedEscrow.getAmount()).isInstanceOf(BigDecimal.class);
        assertThat(storedEscrow.getAmount().toPlainString()).isEqualTo("12.30");
        assertThat(storedEscrow.getAmount()).as("托管金额 = 订单总额（er.md §3 R-01）")
                .isEqualByComparingTo(storedOrder.getTotalAmount());
    }

    @Test
    @Order(6)
    @DisplayName("2.1 唯一键真实生效：uk_order_reviewer 拒同方二次互评；item_id 冗余列可按商品聚合；"
            + "order_event 时间轴按 occurred_at 升序")
    void uniqueKeyAndTimelineBehave() {
        long orderId = uniqueId();
        String itemId = "item_" + orderId;
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 21, 9, 0, 0);

        tradeReviewDao.insert(review(uniqueId(), orderId, itemId, 1001L, 2001L, createdAt));
        assertThrows(PersistenceException.class,
                () -> tradeReviewDao.insert(review(uniqueId(), orderId, itemId, 1001L, 2001L, createdAt)),
                "uk_order_reviewer(order_id, reviewer_id) 必须拒绝同方二次互评");
        assertThat(tradeReviewDao.countByOrderIdAndReviewer(orderId, 1001L)).isEqualTo(1);

        assertThat(tradeReviewDao.countByItemId(itemId)).as("item_id 可按商品聚合").isEqualTo(1);
        List<TradeReviewEntity> byItem = tradeReviewDao.selectPageByItemId(itemId, 10, 0);
        assertThat(byItem).hasSize(1);
        assertThat(byItem.get(0).getItemId()).as("item_id 冗余列往返").isEqualTo(itemId);
        assertThat(byItem.get(0).getOrderId()).isEqualTo(orderId);

        orderEventDao.insert(event(uniqueId(), orderId, "SHIPPED", createdAt.plusHours(2)));
        orderEventDao.insert(event(uniqueId(), orderId, "CREATED", createdAt));
        orderEventDao.insert(event(uniqueId(), orderId, "PAID", createdAt.plusHours(1)));

        List<String> types = orderEventDao.selectByOrderIdOrderByOccurredAt(orderId).stream()
                .map(OrderEventEntity::getEventType)
                .toList();
        assertThat(types).as("时间轴按 occurred_at 升序").containsExactly("CREATED", "PAID", "SHIPPED");
        assertThat(orderEventDao.countByOrderId(orderId)).isEqualTo(3);
    }

    // ── 库与 SQL 工具 ───────────────────────────────────────────────────────

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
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

    private static void execute(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    private static List<String> tables() throws SQLException {
        List<String> tables = new ArrayList<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT table_name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name")) {
            statement.setString(1, DATABASE);
            try (ResultSet resultSet = statement.executeQuery()) {
                while (resultSet.next()) {
                    tables.add(resultSet.getString(1));
                }
            }
        }
        return tables;
    }

    /** 索引名 → （是否唯一，列序列），按 {@code SEQ_IN_INDEX} 保序。 */
    private static Map<String, IndexInfo> indexes(String table) throws SQLException {
        Map<String, IndexInfo> indexes = new LinkedHashMap<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT index_name, column_name, non_unique FROM information_schema.statistics "
                             + "WHERE table_schema = ? AND table_name = ? ORDER BY index_name, seq_in_index")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            try (ResultSet resultSet = statement.executeQuery()) {
                while (resultSet.next()) {
                    String name = resultSet.getString("index_name");
                    boolean unique = resultSet.getInt("non_unique") == 0;
                    IndexInfo info = indexes.computeIfAbsent(name, key -> new IndexInfo(unique, new ArrayList<>()));
                    info.columns().add(resultSet.getString("column_name"));
                }
            }
        }
        return indexes;
    }

    private static long countRows(String table, long orderId) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM " + table + " WHERE order_id = ?")) {
            statement.setLong(1, orderId);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    private static long totalRows(String table) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement("SELECT COUNT(*) FROM " + table)) {
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    /** 用例内自增主键（避免同一次运行内撞唯一键；与雪花号源无关）。 */
    private static long uniqueId() {
        return System.nanoTime();
    }

    private static OrderEntity order(long orderId, long buyerId, LocalDateTime createdAt, BigDecimal totalAmount) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(2001L);
        order.setItemId("item_" + orderId);
        order.setItemName("测试商品");
        order.setQty(1);
        order.setTotalAmount(totalAmount);
        order.setFeeRate(new BigDecimal("0.0125"));
        order.setStatus("PENDING_PAYMENT");
        order.setBuyerName("李*店");
        order.setSellerName("XX农资");
        order.setCreatedAt(createdAt);
        return order;
    }

    private static TradeReviewEntity review(long reviewId, long orderId, String itemId, long reviewerId,
                                            long revieweeId, LocalDateTime createdAt) {
        TradeReviewEntity review = new TradeReviewEntity();
        review.setReviewId(reviewId);
        review.setOrderId(orderId);
        review.setItemId(itemId);
        review.setReviewerId(reviewerId);
        review.setRevieweeId(revieweeId);
        review.setRating(5);
        review.setComment("集成测试互评");
        review.setCreatedAt(createdAt);
        return review;
    }

    private static OrderEventEntity event(long eventId, long orderId, String type, LocalDateTime occurredAt) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(eventId);
        event.setOrderId(orderId);
        event.setEventType(type);
        event.setActorRole("CONSUMER");
        event.setActorId(1001L);
        event.setNote("集成测试事件 " + type);
        event.setOccurredAt(occurredAt);
        event.setCreatedAt(occurredAt);
        return event;
    }

    /** 索引元数据（列序保序，唯一性来自 {@code information_schema.statistics}）。 */
    private record IndexInfo(boolean unique, List<String> columns) {
    }
}