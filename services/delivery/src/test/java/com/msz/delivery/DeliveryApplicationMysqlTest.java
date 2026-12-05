package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.sql.Connection;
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
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

/**
 * 任务 3.1 的「起服务式」验收：<b>真实 Spring 上下文</b>（不是切片）启动后，Boot 的 Flyway 自动迁移
 * 把 {@code V1__delivery_schema.sql} 落到真库，{@code SHOW TABLES}（排除 {@code flyway_schema_history}）
 * 恰为<b>业务表 4 张</b>；并断言 {@code SHOW COLUMNS FROM delivery_order} 含本期新增的
 * {@code trade_order_id} / {@code rider_account_id}、{@code SHOW INDEX FROM delivery_order} 含
 * 唯一索引 {@code uk_trade_order}，最后用自动装配的 {@link DeliveryOrderMapper} 走一次真库往返，
 * 证明 MyBatis-Plus 自动装配（{@code @Mapper} 接口）在容器里可用。
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（root 空口令，R3）。设 {@code DELIVERY_IT_MYSQL=true} 启用。
 * 使用独立库 {@code delivery_it_boot}：Flyway 的 {@code createSchemas} 会自动建库（MySQL 的 schema 即
 * database），首次运行即「空库 + V1」；不碰 {@code delivery_it}（Mapper 级 IT 库）与 {@code delivery}
 * （起服库）。端口随机，不与 8084 冲突。</p>
 *
 * <p>之所以需要这条用例：单表 + 注解式 Mapper + Flyway 的组合只有真起一次容器才验证得到；
 * 同时断言容器里<b>没有</b> {@link MonthlyShardingInterceptor}（design D5：本期不启用按月路由）。</p>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_boot?useUnicode=true&characterEncoding=utf8"
                + "&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true"
})
class DeliveryApplicationMysqlTest {

    /** 独立库名：与 Mapper 级 IT 库 {@code delivery_it}、起服库 {@code delivery} 互不干扰。 */
    private static final String DATABASE = "delivery_it_boot";

    /** 建库连接（不带库名）：Hikari 建池时会立即取连接，故库必须先存在，Flyway 才能接管迁移。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    static {
        if ("true".equalsIgnoreCase(System.getenv("DELIVERY_IT_MYSQL"))) {
            try (Connection connection = java.sql.DriverManager.getConnection(SERVER_URL, "root", "");
                 java.sql.Statement statement = connection.createStatement()) {
                statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
                statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
            } catch (SQLException e) {
                throw new ExceptionInInitializerError(e);
            }
        }
    }

    @Autowired
    private DataSource dataSource;

    @Autowired
    private DeliveryOrderMapper orderMapper;

    @Autowired
    private ApplicationContext applicationContext;

    @Test
    @DisplayName("3.1 起服务后 Flyway 迁移完成：SHOW TABLES 见 4 张业务表；SHOW COLUMNS 含 "
            + "trade_order_id / rider_account_id；SHOW INDEX 含 uk_trade_order；订单可落库读回")
    void springContextStartsFlywayMigratesAndDeliveryOrderRoundTrips() throws SQLException {
        List<String> tables = tables();
        assertThat(tables).as("Flyway 自建库 + V1 迁移历史表").contains("flyway_schema_history");

        List<String> businessTables = tables.stream()
                .filter(table -> !"flyway_schema_history".equals(table))
                .sorted()
                .toList();
        assertThat(businessTables)
                .as("R5/D5：本期 4 张单表——delivery_order / delivery_order_event / delivery_track / "
                        + "delivery_track_anchor，表名不带 _YYYYMM 后缀")
                .containsExactly("delivery_order", "delivery_order_event", "delivery_track",
                        "delivery_track_anchor");

        List<String> orderColumns = columns("delivery_order");
        assertThat(orderColumns).as("er.md §6.1 全列").hasSize(26);
        assertThat(orderColumns)
                .as("v1.3 本期新增两列")
                .contains("trade_order_id", "rider_account_id");
        assertThat(orderColumns).contains("total_amount", "delivery_fee", "created_at");

        Map<String, IndexInfo> indexes = indexes("delivery_order");
        assertThat(indexes).containsKey("uk_trade_order");
        assertThat(indexes.get("uk_trade_order").unique()).as("uk_trade_order 必须是唯一索引（D8/R8）").isTrue();
        assertThat(indexes.get("uk_trade_order").columns()).containsExactly("trade_order_id");
        assertThat(indexes).as("er.md §7.1 的四个二级索引")
                .containsKeys("idx_consumer_created", "idx_merchant_created", "idx_status_created",
                        "idx_rider_created");

        assertThat(applicationContext.getBeanNamesForType(MonthlyShardingInterceptor.class))
                .as("design D5：本期不启用按月路由，容器里不得注册月表拦截器")
                .isEmpty();

        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId("D-BOOT-1");
        order.setTradeOrderId("O-BOOT-1");
        order.setConsumerId(1001L);
        order.setMerchantId("m_1001");
        order.setMerchantPickupLng(new BigDecimal("116.397128"));
        order.setMerchantPickupLat(new BigDecimal("39.916527"));
        order.setAddressLng(new BigDecimal("116.407526"));
        order.setAddressLat(new BigDecimal("39.904030"));
        order.setAddressDetail("测试收货地址");
        order.setItems("[{\"itemId\":\"item_1\",\"qty\":1}]");
        order.setStatus("DELIVERING");
        order.setRiderId("r_20260901001");
        order.setRiderAccountId(9001L);
        order.setCreatedAt(LocalDateTime.of(2026, 11, 30, 20, 0, 0));

        assertThat(orderMapper.insert(order)).isEqualTo(1);
        DeliveryOrderEntity stored = orderMapper.selectByOrderId("D-BOOT-1");
        assertThat(stored).isNotNull();
        assertThat(stored.getTradeOrderId()).isEqualTo("O-BOOT-1");
        assertThat(stored.getRiderAccountId()).isEqualTo(9001L);
        assertThat(stored.getStatus()).isEqualTo("DELIVERING");
        assertThat(stored.getTotalAmount()).isEqualByComparingTo(new BigDecimal("0.00"));
    }

    /** 业务表清单（排除 Flyway 历史表在调用方做；这里返回当前 schema 全部表）。 */
    private List<String> tables() throws SQLException {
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

    /** {@code SHOW COLUMNS FROM <table>} 的 Field 列（按表内定义顺序）。 */
    private List<String> columns(String table) throws SQLException {
        List<String> columns = new ArrayList<>();
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement();
             ResultSet resultSet = statement.executeQuery("SHOW COLUMNS FROM " + table)) {
            while (resultSet.next()) {
                columns.add(resultSet.getString("Field"));
            }
        }
        return columns;
    }

    /** {@code SHOW INDEX FROM <table>} → 索引名 → （唯一性，列序列，按 {@code Seq_in_index} 保序）。 */
    private Map<String, IndexInfo> indexes(String table) throws SQLException {
        Map<String, IndexInfo> indexes = new LinkedHashMap<>();
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement();
             ResultSet resultSet = statement.executeQuery("SHOW INDEX FROM " + table)) {
            while (resultSet.next()) {
                String name = resultSet.getString("Key_name");
                boolean unique = resultSet.getInt("Non_unique") == 0;
                IndexInfo info = indexes.computeIfAbsent(name, key -> new IndexInfo(unique, new ArrayList<>()));
                info.columns().add(resultSet.getString("Column_name"));
            }
        }
        return indexes;
    }

    /** 索引元数据（列序保序，唯一性来自 {@code SHOW INDEX} 的 {@code Non_unique}）。 */
    private record IndexInfo(boolean unique, List<String> columns) {
    }
}