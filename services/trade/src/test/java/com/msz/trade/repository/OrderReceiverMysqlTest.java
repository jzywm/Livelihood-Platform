package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.pojo.entity.OrderEntity;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLIntegrityConstraintViolationException;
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
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 2.1 / 2.2 / 2.3 的真实 MySQL 验收：收货信息三列 + 调度租约表（本组「数据层」）。
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（root 空口令）。设 {@code TRADE_IT_MYSQL=true} 启用；
 * 连接可用系统属性覆盖：{@code -Dtrade.it.host=127.0.0.1:3307 -Dtrade.it.database=trade_it_receiver
 * -Dtrade.it.user=root -Dtrade.it.password=}。</p>
 *
 * <p><b>库生命周期</b>：{@link BeforeAll} 先 {@code DROP DATABASE IF EXISTS} + {@code CREATE DATABASE}，
 * 再用<b>生产迁移脚本</b> {@code classpath:db/migration} 跑 Flyway（V1 + V2）——每次运行都是「空库 +
 * 全量迁移」，不污染 {@code trade} 库（该库留给起服验证）。默认库名 {@code trade_it_receiver}，
 * 与既有 {@code TradeDataMysqlTest} 的 {@code trade_it} 分开，避免并行构建互相 DROP。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ol>
 *   <li>{@code v2AddsReceiverColumnsAndLeaseTable}——{@code order_202611} 有
 *       {@code receiver_name varchar(64) NULL} / {@code receiver_phone varchar(32) NULL} /
 *       {@code receiver_address varchar(255) NULL} 三列且默认 NULL；{@code scheduled_task_lease}
 *       存在，主键 {@code PRIMARY KEY(task_name)}（无第二套 uk），重复 task_name 被拒（任务 2.1 / 2.2）；</li>
 *   <li>{@code receiverRoundTripKeepsChineseAddress}——三列按原值读回（含中文地址，任务 2.3）；</li>
 *   <li>{@code legacyOrderWithoutReceiverInfoReadsBackAsNull}——不传收货信息的历史语义：三列读回
 *       {@code null}，不造假地址、不报错（任务 2.1「既有行不回填」的读侧）；</li>
 *   <li>{@code addressAtVarchar255BoundaryRoundTripsAndOverlongIsRejected}——255 个中文字符（列边界）
 *       原值往返、不静默截断；256 个字符被严格模式拒绝且不落行（任务 2.3「超长截断边界」）。</li>
 * </ol>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
class OrderReceiverMysqlTest {

    /** 本地 MySQL（docker compose 映射 3307）；可用 {@code -Dtrade.it.host} 覆盖。 */
    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");

    /** 本类专用集成库（每次运行重建，避免与 TradeDataMysqlTest 的 trade_it 互删）。 */
    private static final String DATABASE = System.getProperty("trade.it.database", "trade_it_receiver");

    private static final String USER = System.getProperty("trade.it.user", "root");

    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    /** V1 唯一物理月表（编写当月 2026-11），V2 的 ALTER 打在这张表上。 */
    private static final String ORDER_TABLE = "order_202611";

    private static final String LEASE_TABLE = "scheduled_task_lease";

    private static DataSource dataSource;

    private static OrderDao orderDao;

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
    }

    @Test
    @DisplayName("任务 2.1/2.2：V2 后 order_202611 含收货三列（varchar 64/32/255、可空、DEFAULT NULL）；"
            + "scheduled_task_lease 存在且主键为 task_name、重复任务名被拒")
    void v2AddsReceiverColumnsAndLeaseTable() throws SQLException {
        assertThat(tables()).as("V2 迁移后月表仍在").contains(ORDER_TABLE);
        assertThat(tables()).as("V2 新增调度租约表").contains(LEASE_TABLE);

        Map<String, ColumnInfo> orderColumns = columns(ORDER_TABLE);
        assertThat(orderColumns).containsKeys("receiver_name", "receiver_phone", "receiver_address");

        assertColumn(orderColumns.get("receiver_name"), "varchar", 64L, true);
        assertColumn(orderColumns.get("receiver_phone"), "varchar", 32L, true);
        assertColumn(orderColumns.get("receiver_address"), "varchar", 255L, true);

        Map<String, IndexInfo> leaseIndexes = indexes(LEASE_TABLE);
        assertThat(leaseIndexes).as("租约唯一性只由主键承担（不另建 uk）").containsOnlyKeys("PRIMARY");
        assertThat(leaseIndexes.get("PRIMARY").columns()).as("PRIMARY KEY(task_name)")
                .containsExactly("task_name");
        assertThat(leaseIndexes.get("PRIMARY").unique()).isTrue();

        Map<String, ColumnInfo> leaseColumns = columns(LEASE_TABLE);
        assertThat(leaseColumns).containsKeys("task_name", "holder", "expires_at", "updated_at");
        assertColumn(leaseColumns.get("task_name"), "varchar", 64L, false);
        assertColumn(leaseColumns.get("holder"), "varchar", 64L, false);
        assertColumn(leaseColumns.get("expires_at"), "datetime", null, false);
        assertThat(leaseColumns.get("expires_at").datetimePrecision()).as("expires_at datetime(3)")
                .isEqualTo(3);
        assertColumn(leaseColumns.get("updated_at"), "datetime", null, false);
        assertThat(leaseColumns.get("updated_at").datetimePrecision()).as("updated_at datetime(3)")
                .isEqualTo(3);
        assertThat(leaseColumns.get("updated_at").defaultValue()).as("updated_at 自动维护")
                .containsIgnoringCase("current_timestamp");

        execute("INSERT INTO " + LEASE_TABLE
                + " (task_name, holder, expires_at) VALUES ('auto-close-timeout', 'trade-a', '2026-11-30 10:00:00.000')");
        assertThrows(SQLIntegrityConstraintViolationException.class,
                () -> execute("INSERT INTO " + LEASE_TABLE
                        + " (task_name, holder, expires_at) VALUES ('auto-close-timeout', 'trade-b', '2026-11-30 10:01:00.000')"),
                "task_name 是主键：同一任务全局至多一行租约");
        assertThat(count("SELECT COUNT(*) FROM " + LEASE_TABLE)).isEqualTo(1);
    }

    @Test
    @DisplayName("任务 2.3：收货三列按原值读回（中文姓名 / 电话 / 中文地址，utf8mb4 不丢字）")
    void receiverRoundTripKeepsChineseAddress() {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 25, 9, 30, 0);

        OrderEntity order = order(orderId, buyerId, createdAt);
        order.setReceiverName("李四");
        order.setReceiverPhone("13800138000");
        order.setReceiverAddress("河北省石家庄市裕华区 XX 路 88 号 3 单元 501 室");
        assertThat(orderDao.insert(order)).isEqualTo(1);

        OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(stored).isNotNull();
        assertThat(stored.getReceiverName()).as("收货人姓名原值往返").isEqualTo("李四");
        assertThat(stored.getReceiverPhone()).as("联系电话原值往返").isEqualTo("13800138000");
        assertThat(stored.getReceiverAddress()).as("中文地址原值往返（utf8mb4 不丢字、不改写）")
                .isEqualTo("河北省石家庄市裕华区 XX 路 88 号 3 单元 501 室");
    }

    @Test
    @DisplayName("任务 2.1：不传收货信息的历史行语义——三列读回 null，不造假地址、不报错")
    void legacyOrderWithoutReceiverInfoReadsBackAsNull() {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 26, 8, 0, 0);

        assertThat(orderDao.insert(order(orderId, buyerId, createdAt))).isEqualTo(1);

        OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(stored).isNotNull();
        assertThat(stored.getReceiverName()).isNull();
        assertThat(stored.getReceiverPhone()).isNull();
        assertThat(stored.getReceiverAddress()).isNull();
    }

    @Test
    @DisplayName("任务 2.3：receiver_address varchar(255) 边界——255 个中文字符原值往返不截断；"
            + "256 个字符被严格模式拒绝且不落行")
    void addressAtVarchar255BoundaryRoundTripsAndOverlongIsRejected() throws SQLException {
        long buyerId = uniqueId();
        long orderId = uniqueId();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 27, 10, 0, 0);
        String boundaryAddress = "河".repeat(255);

        OrderEntity boundary = order(orderId, buyerId, createdAt);
        boundary.setReceiverName("王".repeat(64));
        boundary.setReceiverPhone("1".repeat(32));
        boundary.setReceiverAddress(boundaryAddress);
        assertThat(orderDao.insert(boundary)).isEqualTo(1);

        OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(stored).isNotNull();
        assertThat(stored.getReceiverAddress()).as("恰在列边界（255 字符）必须原样保留")
                .isEqualTo(boundaryAddress).hasSize(255);
        assertThat(stored.getReceiverName()).as("receiver_name 恰在 64 字符边界").hasSize(64);
        assertThat(stored.getReceiverPhone()).as("receiver_phone 恰在 32 字符边界").hasSize(32);

        long overlongOrderId = uniqueId();
        long rowCountBefore = count("SELECT COUNT(*) FROM " + ORDER_TABLE);
        OrderEntity overlong = order(overlongOrderId, uniqueId(), createdAt);
        overlong.setReceiverAddress("河".repeat(256));

        assertThrows(PersistenceException.class, () -> orderDao.insert(overlong),
                "MySQL 严格模式（STRICT_TRANS_TABLES）下 256 字符必须报错，不得静默截断");
        assertThat(count("SELECT COUNT(*) FROM " + ORDER_TABLE))
                .as("超长插入失败后不得留下半行").isEqualTo(rowCountBefore);
        assertThat(orderDao.selectByOrderIdOnly(overlongOrderId, createdAt)).isNull();
    }

    // ── 库与 SQL 工具 ───────────────────────────────────────────────────────

    private static void assertColumn(ColumnInfo column, String dataType, Long maxLength, boolean nullable) {
        assertThat(column).as("列必须存在").isNotNull();
        assertThat(column.dataType()).as("数据类型").isEqualTo(dataType);
        if (maxLength != null) {
            assertThat(column.maxLength()).as("字符长度").isEqualTo(maxLength);
        }
        assertThat(column.nullable()).as("可空（V2 只加列，不收紧 NOT NULL）").isEqualTo(nullable);
        if (nullable) {
            assertThat(column.defaultValue()).as("新增列 DEFAULT NULL（不回填既有行）").isNull();
        }
    }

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

    private static long count(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql);
             ResultSet resultSet = statement.executeQuery()) {
            assertThat(resultSet.next()).isTrue();
            return resultSet.getLong(1);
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

    /** 列元数据（列名 → 类型 / 字符长度 / 可空 / 默认值 / 时间精度）。 */
    private static Map<String, ColumnInfo> columns(String table) throws SQLException {
        Map<String, ColumnInfo> columns = new LinkedHashMap<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT column_name, data_type, character_maximum_length, is_nullable, column_default, "
                             + "datetime_precision FROM information_schema.columns "
                             + "WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            try (ResultSet resultSet = statement.executeQuery()) {
                while (resultSet.next()) {
                    Long maxLength = resultSet.getObject("character_maximum_length") == null
                            ? null
                            : resultSet.getLong("character_maximum_length");
                    Integer precision = resultSet.getObject("datetime_precision") == null
                            ? null
                            : resultSet.getInt("datetime_precision");
                    columns.put(resultSet.getString("column_name"), new ColumnInfo(
                            resultSet.getString("data_type"),
                            maxLength,
                            "YES".equals(resultSet.getString("is_nullable")),
                            resultSet.getString("column_default"),
                            precision));
                }
            }
        }
        return columns;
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

    /** 用例内自增主键（避免同一次运行内撞唯一键；与雪花号源无关）。 */
    private static long uniqueId() {
        return System.nanoTime();
    }

    /** 最小可插入订单：收货信息三列不给（NULL），需要时由用例显式 set。 */
    private static OrderEntity order(long orderId, long buyerId, LocalDateTime createdAt) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(2001L);
        order.setItemId("item_" + orderId);
        order.setItemName("测试商品");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("12.30"));
        order.setFeeRate(new BigDecimal("0.0125"));
        order.setStatus("PENDING_PAYMENT");
        order.setBuyerName("李*店");
        order.setSellerName("XX农资");
        order.setCreatedAt(createdAt);
        return order;
    }

    private record ColumnInfo(String dataType, Long maxLength, boolean nullable, String defaultValue,
                              Integer datetimePrecision) {
    }

    private record IndexInfo(boolean unique, List<String> columns) {
    }
}