package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.pojo.entity.OrderEntity;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.core.api.output.MigrateResult;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 2.1 / G6 的真实 MySQL 验收：{@code V4__trade_order_receiver_all_months.sql}
 * 必须给**所有已存在的** {@code order_YYYYMM} 月表补齐收货信息三列，而不是只补 {@code order_202611}。
 * 同批 {@code V3__trade_write_idempotency.sql}（写操作幂等表，Ruling G6-b）保留在 V4 之前，
 * 本用例按真实迁移顺序 V1 → V2 → V3 → V4 执行。
 *
 * <p><b>场景</b>：环境里先有 V1 结构的更早月份表（本用例现造 {@code order_202610}，并从
 * {@code order_202611} 的 {@code LIKE} 结果里 DROP 掉三列模拟 V1 形态），再应用 V4：</p>
 * <ol>
 *   <li>旧月表被补齐三列（varchar 64 / 32 / 255、可空、DEFAULT NULL，列定义与 V2 一致）；</li>
 *   <li>跨月读不再报 {@code Unknown column 'receiver_name'}——用生产 {@link OrderDao} 的点查
 *       （Mapper 的 {@code COLUMNS} 含三列）读回旧月表的行，三列为 {@code null}；</li>
 *   <li>幂等：再造一张旧月表 {@code order_202609}、删掉 Flyway 的 V4 历史行后重跑 V4，不报错、
 *       不重复加列（每张表每列恰好 1 个）；</li>
 *   <li>过程中创建的过程对象用完即 DROP，{@code information_schema.routines} 无残留。</li>
 * </ol>
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（root 空口令），设 {@code TRADE_IT_MYSQL=true} 启用；
 * 使用独立库 {@code trade_it_all_months}，不碰 {@code trade} / {@code trade_it} /
 * {@code trade_it_receiver} / {@code trade_boot}。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
class OrderReceiverAllMonthsMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");

    /** 本类专用库（每次运行重建）。 */
    private static final String DATABASE = System.getProperty("trade.it.all.months.database", "trade_it_all_months");

    private static final String USER = System.getProperty("trade.it.user", "root");

    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    /** 当月表（V1 + V2 已建，三列已存在）。 */
    private static final String CURRENT_TABLE = "order_202611";

    /** 假旧月表（V1 结构，三列缺失；V4 必须补齐）。 */
    private static final String OLD_TABLE = "order_202610";

    /** 第二次幂等验证时再造的旧月表。 */
    private static final String OLDER_TABLE = "order_202609";

    private static final String PROCEDURE = "trade_add_receiver_columns_to_all_months";

    private static DataSource dataSource;

    /** 旧月表里的既有订单（V1 结构插入，收货三列此时还不存在）。 */
    private static final long LEGACY_ORDER_ID = 20261015001L;

    private static final LocalDateTime LEGACY_CREATED_AT = LocalDateTime.of(2026, 10, 15, 8, 0, 0);

    @BeforeAll
    static void recreateFreshDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
        dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
    }

    @Test
    @DisplayName("G6：V4 给所有已存在的 order_YYYYMM 补齐收货三列（旧月表 order_202610 也被补上），"
            + "跨月 DAO 读不报 Unknown column；重复执行幂等且不留过程对象")
    void v4BackfillsAllExistingOrderMonthTablesAndIsRepeatable() throws SQLException {
        // 1) 只应用 V1 + V2：当月表有三列，旧月表还不存在
        MigrateResult toV2 = flyway("2").migrate();
        assertThat(toV2.migrationsExecuted).as("先落到 V2").isEqualTo(2);
        assertReceiverColumns(CURRENT_TABLE);
        assertThat(tableExists(OLD_TABLE)).as("旧月表由本用例现造").isFalse();

        // 2) 造一张 V1 形态的旧月表：LIKE 当月后 DROP 三列，再插一条既有订单
        execute("CREATE TABLE " + OLD_TABLE + " LIKE " + CURRENT_TABLE);
        execute("ALTER TABLE " + OLD_TABLE + " DROP COLUMN receiver_name, "
                + "DROP COLUMN receiver_phone, DROP COLUMN receiver_address");
        execute("INSERT INTO " + OLD_TABLE + " (order_id, buyer_id, seller_id, item_id, qty, total_amount, "
                + "fee_rate, status, created_at) VALUES (" + LEGACY_ORDER_ID + ", 2001, 2001, 'item-legacy', 1, "
                + "12.30, 0.0125, 'PENDING_PAYMENT', '2026-10-15 08:00:00.000')");
        assertThat(receiverColumnCount(OLD_TABLE)).as("旧月表初始无收货三列").isZero();

        // 3) 应用 V4（同批未应用的 V3 幂等表会一起落）：补齐旧月表（当月表已有三列，跳过）
        MigrateResult toLatest = flyway(null).migrate();
        assertThat(toLatest.migrationsExecuted).as("至少新增 V4 一支迁移（V3 未应用时一并落）")
                .isGreaterThanOrEqualTo(1);
        assertThat(migrationScriptCount("V4__trade_order_receiver_all_months.sql"))
                .as("V4 已记录为成功迁移").isEqualTo(1);
        assertReceiverColumns(OLD_TABLE);
        assertReceiverColumns(CURRENT_TABLE);

        // 4) 跨月读：生产 Mapper 的 COLUMNS 含三列，旧月表补齐后才可能成功
        OrderDao orderDao = new OrderDao(sessionFactory(dataSource));
        OrderEntity legacy = orderDao.selectByOrderIdOnly(LEGACY_ORDER_ID, LEGACY_CREATED_AT);
        assertThat(legacy).as("旧月表补齐后可按 2026-10 路由读回").isNotNull();
        assertThat(legacy.getReceiverName()).isNull();
        assertThat(legacy.getReceiverPhone()).isNull();
        assertThat(legacy.getReceiverAddress()).isNull();

        // 5) 过程对象用完即删，无残留
        assertThat(procedureCount()).as("V4 的存储过程执行完必须 DROP").isZero();

        // 6) 幂等：再造一张旧月表，删掉 V4 历史行后重跑 V4（真实再执行一遍，不是 Flyway no-op）
        execute("CREATE TABLE " + OLDER_TABLE + " LIKE " + CURRENT_TABLE);
        execute("ALTER TABLE " + OLDER_TABLE + " DROP COLUMN receiver_name, "
                + "DROP COLUMN receiver_phone, DROP COLUMN receiver_address");
        assertThat(receiverColumnCount(OLDER_TABLE)).isZero();
        execute("DELETE FROM flyway_schema_history WHERE version = '4'");

        MigrateResult replay = flyway(null).migrate();
        assertThat(replay.migrationsExecuted).as("V4 可重复执行").isEqualTo(1);
        assertThat(migrationScriptCount("V4__trade_order_receiver_all_months.sql"))
                .as("重放后 V4 仍只有一条成功记录").isEqualTo(1);
        assertReceiverColumns(OLDER_TABLE);
        assertReceiverColumns(OLD_TABLE);
        assertReceiverColumns(CURRENT_TABLE);
        assertThat(procedureCount()).as("重复执行后过程同样被 DROP").isZero();
    }

    // ── 断言与 SQL 工具 ─────────────────────────────────────────────────────

    /** 三列都存在、类型 / 长度 / 可空 / 默认值 / 注释口径与 V2 一致，且每列恰好一个。 */
    private static void assertReceiverColumns(String table) throws SQLException {
        Map<String, ColumnInfo> columns = receiverColumns(table);
        assertThat(columns.keySet()).as(table + " 的收货三列").containsExactly(
                "receiver_name", "receiver_phone", "receiver_address");
        assertColumn(table, columns.get("receiver_name"), 64L);
        assertColumn(table, columns.get("receiver_phone"), 32L);
        assertColumn(table, columns.get("receiver_address"), 255L);
        for (String column : new String[]{"receiver_name", "receiver_phone", "receiver_address"}) {
            assertThat(columnCount(table, column)).as(table + "." + column + " 不得重复").isEqualTo(1);
        }
    }

    private static void assertColumn(String table, ColumnInfo column, long expectedLength) {
        assertThat(column).as(table + " 列元数据").isNotNull();
        assertThat(column.dataType()).isEqualTo("varchar");
        assertThat(column.maxLength()).isEqualTo(expectedLength);
        assertThat(column.nullable()).as("可空（V2/V4 都只加列）").isTrue();
        assertThat(column.defaultValue()).as("DEFAULT NULL").isNull();
        assertThat(column.comment()).as("中文注释口径与 V2 一致").contains("下单快照");
    }

    private static long columnCount(String table, String column) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = ? "
                             + "AND table_name = ? AND column_name = ?")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            statement.setString(3, column);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    private static long receiverColumnCount(String table) throws SQLException {
        return count("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = '"
                + DATABASE + "' AND table_name = '" + table + "' AND column_name LIKE 'receiver\\_%'");
    }

    private static long procedureCount() throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = ? "
                             + "AND routine_name = ?")) {
            statement.setString(1, DATABASE);
            statement.setString(2, PROCEDURE);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    /** 指定迁移脚本在 flyway_schema_history 里的成功记录数（重放后仍应为 1）。 */
    private static long migrationScriptCount(String script) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM flyway_schema_history WHERE script = ? AND success = 1")) {
            statement.setString(1, script);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    private static boolean tableExists(String table) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = ?")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1) > 0;
            }
        }
    }

    private static Map<String, ColumnInfo> receiverColumns(String table) throws SQLException {
        Map<String, ColumnInfo> columns = new LinkedHashMap<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT column_name, data_type, character_maximum_length, is_nullable, column_default, "
                             + "column_comment FROM information_schema.columns "
                             + "WHERE table_schema = ? AND table_name = ? AND column_name LIKE 'receiver\\_%' "
                             + "ORDER BY ordinal_position")) {
            statement.setString(1, DATABASE);
            statement.setString(2, table);
            try (ResultSet resultSet = statement.executeQuery()) {
                while (resultSet.next()) {
                    Long maxLength = resultSet.getObject("character_maximum_length") == null
                            ? null
                            : resultSet.getLong("character_maximum_length");
                    columns.put(resultSet.getString("column_name"), new ColumnInfo(
                            resultSet.getString("data_type"),
                            maxLength,
                            "YES".equals(resultSet.getString("is_nullable")),
                            resultSet.getString("column_default"),
                            resultSet.getString("column_comment")));
                }
            }
        }
        return columns;
    }

    private static Flyway flyway(String targetVersion) {
        FluentConfiguration configuration = Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true);
        if (targetVersion != null) {
            configuration.target(MigrationVersion.fromVersion(targetVersion));
        }
        return configuration.load();
    }

    private static SqlSessionFactory sessionFactory(DataSource dataSource) {
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        MonthlyShardingInterceptor orderInterceptor = configuration.orderMonthlyShardingInterceptor();
        MonthlyShardingInterceptor escrowInterceptor = configuration.escrowMonthlyShardingInterceptor();
        return new TradeDaoSupport(orderInterceptor, escrowInterceptor).factory(dataSource);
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

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }

    private record ColumnInfo(String dataType, Long maxLength, boolean nullable, String defaultValue,
                              String comment) {
    }
}