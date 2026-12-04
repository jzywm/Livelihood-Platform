package com.msz.trade;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.repository.OrderDao;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * 任务 2.1 的「起服务式」验收：<b>真实 Spring 上下文</b>（不是切片）启动后，
 * Boot 的 Flyway 自动迁移把 {@code V1__trade_schema.sql} + {@code V2__trade_order_receiver.sql}
 * 落到真实库，{@code SHOW TABLES}（排除 {@code flyway_schema_history}）为
 * <b>业务表 4 张 + 基础设施表 2 张</b>（{@code scheduled_task_lease}、design D4；
 * {@code trade_write_idempotency}、design D6/V3）；并顺带证明生产装配
 * （{@code config/TradeShardingConfiguration} + MyBatis 工厂 + 两个月表拦截器）在容器里可用、
 * 且订单能落进 {@code order_202611}。
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（root 空口令）。设 {@code TRADE_IT_MYSQL=true} 启用。
 * 使用独立库 {@code trade_boot}：Flyway 的 {@code createSchemas} 会自动建库（MySQL 的 schema 即
 * database），因此首次运行即为「空库 + V1 + V2」；不碰 {@code trade}（G1 起服库）与 {@code trade_it}
 * （DAO 级 IT 库）。端口随机，不与 8087 冲突。</p>
 *
 * <p>之所以需要这条用例：DAO 级 IT 是手写装配（{@code TradeDaoSupport}），验证不到
 * 「Spring Boot 自动配置 + 本服务的 {@code @Configuration}」是否真的收口成一个
 * {@code SqlSessionFactory}（MyBatis-Plus starter 的自动装配必须退让）；这条用例把它钉死。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/trade_boot?useUnicode=true&characterEncoding=utf8"
                + "&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true"
})
class TradeApplicationMysqlTest {

    /** 独立库名：与 G1 起服库 {@code trade}、DAO 级 IT 库 {@code trade_it} 互不干扰。 */
    private static final String DATABASE = "trade_boot";

    /**
     * 基础设施表（非业务月表 / 非业务单表）：V2 的调度任务数据库租约（design D4）与
     * V3 的写操作幂等记录（design D6）。
     *
     * <p>与业务表分开断言：业务表口径仍严格为 4 张，新增基础设施表不会让「业务表是否多建」失去守护。</p>
     */
    private static final List<String> INFRASTRUCTURE_TABLES = List.of("scheduled_task_lease",
            "trade_write_idempotency");

    /** 建库连接（不带库名）：Hikari 建池时会立即取连接，故库必须先存在，Flyway 才能接管迁移。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    static {
        if ("true".equalsIgnoreCase(System.getenv("TRADE_IT_MYSQL"))) {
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
    private OrderDao orderDao;

    @Test
    @DisplayName("起服务（Spring 上下文）后 Flyway 迁移完成：业务表 4 张 + 基础设施表 2 张"
            + "（scheduled_task_lease / trade_write_idempotency）；订单可落 order_202611 并读回")
    void springContextStartsFlywayMigratesAndOrderRoundTrips() throws SQLException {
        List<String> tables = tables(DATABASE);
        assertThat(tables).as("Flyway 自建库 + V1/V2 迁移").contains("flyway_schema_history");

        List<String> businessTables = tables.stream()
                .filter(table -> !"flyway_schema_history".equals(table))
                .filter(table -> !INFRASTRUCTURE_TABLES.contains(table))
                .sorted()
                .toList();
        assertThat(businessTables)
                .as("Ruling 1：业务表 4 张——order_202611 / escrow_202611 / trade_review / order_event")
                .containsExactly("escrow_202611", "order_202611", "order_event", "trade_review");

        List<String> infrastructureTables = tables.stream()
                .filter(INFRASTRUCTURE_TABLES::contains)
                .sorted()
                .toList();
        assertThat(infrastructureTables)
                .as("基础设施表 2 张：V2 调度租约 + V3 写操作幂等（design D4 / D6）")
                .containsExactly("scheduled_task_lease", "trade_write_idempotency");

        long buyerId = System.nanoTime();
        long orderId = System.nanoTime() + 7L;
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 25, 12, 0, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(2001L);
        order.setItemId("item_boot");
        order.setQty(2);
        order.setTotalAmount(new BigDecimal("99.90"));
        order.setFeeRate(new BigDecimal("0.0100"));
        order.setStatus("PENDING_PAYMENT");
        order.setCreatedAt(createdAt);

        assertThat(orderDao.insert(order)).isEqualTo(1);
        OrderEntity stored = orderDao.selectByOrderId(orderId, buyerId, createdAt);
        assertThat(stored).isNotNull();
        assertThat(stored.getTotalAmount().toPlainString()).isEqualTo("99.90");
    }

    private List<String> tables(String schema) throws SQLException {
        List<String> tables = new ArrayList<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT table_name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name")) {
            statement.setString(1, schema);
            try (ResultSet resultSet = statement.executeQuery()) {
                while (resultSet.next()) {
                    tables.add(resultSet.getString(1));
                }
            }
        }
        return tables;
    }
}