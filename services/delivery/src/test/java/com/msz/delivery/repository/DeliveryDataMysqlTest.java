package com.msz.delivery.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.testsupport.DeliveryDaoSupport;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.List;
import javax.sql.DataSource;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 3.1 / 3.2 / 3.3 的真库（Mapper 级）验收。
 *
 * <p><b>默认跳过</b>：需要本地 3307 的 MySQL（{@code root} 空口令，父 agent 裁决 R3）。设
 * {@code DELIVERY_IT_MYSQL=true} 启用；可用系统属性覆盖
 * {@code -Ddelivery.it.host=127.0.0.1:3307 -Ddelivery.it.database=delivery_it
 * -Ddelivery.it.user=root -Ddelivery.it.password=}。</p>
 *
 * <p><b>库生命周期</b>：{@link BeforeAll} 先 {@code DROP DATABASE IF EXISTS delivery_it} +
 * {@code CREATE DATABASE}，再用<b>生产迁移脚本</b> {@code classpath:db/migration} 跑 Flyway——
 * 每次运行都是「空库 + V1__delivery_schema.sql」，不碰 {@code trade*}、{@code delivery} 等库。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ol>
 *   <li>{@code orderRoundTripKeepsOriginalValues}（3.2）——插入后按 {@code order_id} 读回，
 *       两列新增字段（{@code trade_order_id} / {@code rider_account_id}）与坐标、JSON、金额占位逐项相等；</li>
 *   <li>{@code duplicateTradeOrderIdIsRejectedAsIdentifiableConflict}（3.2 / D8 / R8）——同一
 *       {@code trade_order_id} 再插一张单 → MySQL 1062 且错误信息含 {@code uk_trade_order}；
 *       {@code NULL} 不参与唯一判定（NULL 豁免）；</li>
 *   <li>{@code eventRepositoryAppendsTwiceAndCountsTwo}（3.3）——仓储两次追加后行数为 2，
 *       且事件仓储没有任何更新语义的入口（方法集由无 DB 的契约用例守护）。</li>
 * </ol>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
class DeliveryDataMysqlTest {

    /** 本地 MySQL（docker compose 映射 3307，R3）；可用 {@code -Ddelivery.it.host} 覆盖。 */
    private static final String HOST = System.getProperty("delivery.it.host", "127.0.0.1:3307");

    /** 集成测试专用库（每次运行重建）；可用 {@code -Ddelivery.it.database} 覆盖。 */
    private static final String DATABASE = System.getProperty("delivery.it.database", "delivery_it");

    private static final String USER = System.getProperty("delivery.it.user", "root");

    private static final String PASSWORD = System.getProperty("delivery.it.password", "");

    private static DataSource dataSource;

    private static SqlSessionFactory sessionFactory;

    private static DeliveryOrderEventRepository eventRepository;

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

        sessionFactory = new DeliveryDaoSupport().factory(dataSource);
        eventRepository = new DeliveryOrderEventRepository(sessionFactory);
    }

    @Test
    @DisplayName("3.2 真库往返：插入 delivery_order 后按 order_id 读回，trade_order_id / rider_account_id / "
            + "坐标 / JSON / 状态 / 毫秒时间原值相等；金额两列由库默认 0.00 占位（R4）")
    void orderRoundTripKeepsOriginalValues() {
        DeliveryOrderEntity order = order("D-IT-RT-1", "O-IT-RT-1");
        order.setReceiverPhone("ENC:iv+tag+base64");
        order.setItems("[{\"itemId\":\"item_1\",\"qty\":2}]");
        order.setCargoType("NORMAL");
        order.setCargoWeightKg(new BigDecimal("1.50"));
        order.setCargoVolumeM3(new BigDecimal("0.02"));
        order.setVehicleRequired("E_BIKE");
        order.setRemark("集成测试备注");
        order.setEstimatedAt(LocalDateTime.of(2026, 12, 1, 10, 30, 0, 500_000_000));

        assertThat(insert(order)).isEqualTo(1);

        DeliveryOrderEntity stored;
        try (SqlSession session = sessionFactory.openSession()) {
            stored = session.getMapper(DeliveryOrderMapper.class)
                    .selectByOrderId(order.getOrderId());
        }

        assertThat(stored).as("按 order_id 必须读到刚插入的行").isNotNull();
        assertThat(stored.getOrderId()).isEqualTo("D-IT-RT-1");
        assertThat(stored.getTradeOrderId()).as("v1.3 新增列 trade_order_id").isEqualTo("O-IT-RT-1");
        assertThat(stored.getRiderAccountId()).as("v1.3 新增列 rider_account_id").isEqualTo(9001L);
        assertThat(stored.getConsumerId()).isEqualTo(1001L);
        assertThat(stored.getMerchantId()).isEqualTo("m_1001");
        assertThat(stored.getMerchantName()).isEqualTo("测试商户");
        assertThat(stored.getMerchantPickupLng().toPlainString()).isEqualTo("116.397128");
        assertThat(stored.getMerchantPickupLat().toPlainString()).isEqualTo("39.916527");
        assertThat(stored.getMerchantPickupDetail()).isEqualTo("测试取货点");
        assertThat(stored.getAddressLng().toPlainString()).isEqualTo("116.407526");
        assertThat(stored.getAddressLat().toPlainString()).isEqualTo("39.904030");
        assertThat(stored.getAddressDetail()).isEqualTo("测试收货地址");
        assertThat(stored.getReceiverName()).isEqualTo("张三");
        assertThat(stored.getReceiverPhone()).isEqualTo("ENC:iv+tag+base64");
        assertThat(stored.getItems()).as("JSON 列原样可读（MySQL 会规范化键序与空白）")
                .contains("item_1")
                .contains("qty");
        assertThat(stored.getCargoType()).isEqualTo("NORMAL");
        assertThat(stored.getCargoWeightKg().toPlainString()).isEqualTo("1.50");
        assertThat(stored.getCargoVolumeM3().toPlainString()).isEqualTo("0.02");
        assertThat(stored.getVehicleRequired()).isEqualTo("E_BIKE");
        assertThat(stored.getRemark()).isEqualTo("集成测试备注");
        assertThat(stored.getStatus()).as("存量状态字段原值往返").isEqualTo("DELIVERING");
        assertThat(stored.getRiderId()).isEqualTo("r_20260901001");
        assertThat(stored.getEstimatedAt()).isEqualTo(order.getEstimatedAt());
        assertThat(stored.getCreatedAt()).as("DATETIME(3) 毫秒精度往返").isEqualTo(order.getCreatedAt());
        assertThat(stored.getTotalAmount()).as("金额列本期占位：库默认 0.00（R4 / R-01）")
                .isEqualByComparingTo(new BigDecimal("0.00"));
        assertThat(stored.getTotalAmount()).isInstanceOf(BigDecimal.class);
        assertThat(stored.getDeliveryFee()).isEqualByComparingTo(new BigDecimal("0.00"));
    }

    @Test
    @DisplayName("3.2/D8 唯一约束：同一 trade_order_id 再插一张单 → MySQL 1062 且信息含 uk_trade_order；"
            + "trade_order_id 为 NULL 的两张单可共存（R8 NULL 豁免）")
    void duplicateTradeOrderIdIsRejectedAsIdentifiableConflict() throws SQLException {
        DeliveryOrderEntity first = order("D-IT-UK-1", "O-IT-UK-1");
        assertThat(insert(first)).isEqualTo(1);

        DeliveryOrderEntity duplicate = order("D-IT-UK-2", "O-IT-UK-1");
        PersistenceException failure = assertThrows(PersistenceException.class,
                () -> insert(duplicate),
                "uk_trade_order(trade_order_id) 必须拒绝同一交易单的第二张配送单（D8）");

        SQLException sqlException = deepestSqlException(failure);
        assertNotNull(sqlException, "唯一键冲突必须是可识别的 SQLException（而非被吞成普通异常）");
        assertThat(sqlException.getErrorCode()).as("MySQL 1062 = Duplicate entry")
                .isEqualTo(1062);
        assertThat(sqlException.getMessage()).as("错误信息必须点名 uk_trade_order，便于建单路径识别")
                .contains("uk_trade_order");
        assertThat(countOrdersByTradeOrderId("O-IT-UK-1")).as("冲突后仍只有首次那一张单").isEqualTo(1);

        // R8：NULL 不参与唯一判定——未来无交易单号的直下单可并存
        assertThat(insert(order("D-IT-NULL-1", null))).isEqualTo(1);
        assertThat(insert(order("D-IT-NULL-2", null))).isEqualTo(1);
    }

    @Test
    @DisplayName("3.3 事件仓储只增不改：append 两次 → 单订单事件行数为 2（仓储计数与真库 COUNT 一致），"
            + "时间轴按 created_at 升序")
    void eventRepositoryAppendsTwiceAndCountsTwo() throws SQLException {
        String orderId = "D-IT-EVT-1";
        LocalDateTime firstTime = LocalDateTime.of(2026, 11, 30, 12, 0, 0, 100_000_000);

        DeliveryOrderEventEntity created = event(orderId, "STATUS_CHANGE", "SYSTEM", firstTime);
        created.setToStatus("DELIVERING");
        created.setReason("演示口径：跳过支付/接单/备货，见 P-34");
        assertThat(eventRepository.append(created)).isEqualTo(1);

        DeliveryOrderEventEntity pickup = event(orderId, "RIDER_PICKUP", "RIDER", firstTime.plusSeconds(60));
        pickup.setFromStatus("DELIVERING");
        pickup.setToStatus("DELIVERING");
        assertThat(eventRepository.append(pickup)).isEqualTo(1);

        assertThat(eventRepository.countByOrderId(orderId))
                .as("两次追加后仓储计数为 2").isEqualTo(2);
        assertThat(countRows("delivery_order_event", orderId))
                .as("真库 COUNT 同为 2（没有隐藏的覆盖写）").isEqualTo(2);

        List<DeliveryOrderEventEntity> timeline = eventRepository.listByOrderId(orderId);
        assertThat(timeline).hasSize(2);
        assertThat(timeline.get(0).getAction()).isEqualTo("STATUS_CHANGE");
        assertThat(timeline.get(1).getAction()).isEqualTo("RIDER_PICKUP");
        assertThat(timeline.get(0).getOccurredAt()).isBefore(timeline.get(1).getOccurredAt());
    }

    // ── 行构造与 SQL 工具 ───────────────────────────────────────────────────

    /** 一张坐标/地址齐全、{@code status=DELIVERING} 的配送单（金额两列不设，走库默认 0.00）。 */
    private static DeliveryOrderEntity order(String orderId, String tradeOrderId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setTradeOrderId(tradeOrderId);
        order.setConsumerId(1001L);
        order.setMerchantId("m_1001");
        order.setMerchantName("测试商户");
        order.setMerchantPickupLng(new BigDecimal("116.397128"));
        order.setMerchantPickupLat(new BigDecimal("39.916527"));
        order.setMerchantPickupDetail("测试取货点");
        order.setAddressLng(new BigDecimal("116.407526"));
        order.setAddressLat(new BigDecimal("39.904030"));
        order.setAddressDetail("测试收货地址");
        order.setReceiverName("张三");
        order.setReceiverPhone("ENC:phone");
        order.setItems("[{\"itemId\":\"item_1\",\"qty\":2}]");
        order.setCargoType("NORMAL");
        order.setVehicleRequired("E_BIKE");
        order.setStatus("DELIVERING");
        order.setRiderId("r_20260901001");
        order.setRiderAccountId(9001L);
        order.setCreatedAt(LocalDateTime.of(2026, 11, 30, 12, 0, 0, 123_000_000));
        return order;
    }

    private static DeliveryOrderEventEntity event(String orderId, String action, String operatorType,
                                                  LocalDateTime occurredAt) {
        DeliveryOrderEventEntity event = new DeliveryOrderEventEntity();
        event.setEventId(System.nanoTime());
        event.setOrderId(orderId);
        event.setAction(action);
        event.setOperatorType(operatorType);
        event.setOperatorId(operatorType.equals("RIDER") ? "r_20260901001" : "system");
        event.setOccurredAt(occurredAt);
        event.setCreatedAt(occurredAt);
        return event;
    }

    private static int insert(DeliveryOrderEntity order) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(DeliveryOrderMapper.class).insert(order);
            session.commit();
            return rows;
        }
    }

    /** 抛出链上最深的 {@link SQLException}（MyBatis 的 {@code PersistenceException} 直接裹 JDBC 异常）。 */
    private static SQLException deepestSqlException(Throwable failure) {
        Throwable current = failure;
        SQLException found = null;
        while (current != null) {
            if (current instanceof SQLException sqlException) {
                found = sqlException;
            }
            current = current.getCause();
        }
        return found;
    }

    private static long countOrdersByTradeOrderId(String tradeOrderId) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM delivery_order WHERE trade_order_id = ?")) {
            statement.setString(1, tradeOrderId);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }

    private static long countRows(String table, String orderId) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM " + table + " WHERE order_id = ?")) {
            statement.setString(1, orderId);
            try (ResultSet resultSet = statement.executeQuery()) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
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

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }
}