package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/**
 * G18 / G4 验收：<b>真库</b>下的心跳去重窗口按 spec 字面取 1 秒。
 *
 * <p><b>为什么要独立一个类</b>：spec「心跳超频被限流」的字面口径是「同一骑手 <b>1 秒内</b>连续上报
 * 两次」，而 {@link RiderLocationMysqlTest} 为了让用例稳定把窗口配成 60s，只剩单元测试
 * （{@code RiderLocationControllerTest}）用 1s。去重窗口是 Bean 构造期绑定的
 * {@code delivery.heartbeat-dedupe-seconds}，同一 Spring 上下文里改不了，所以这里用一份
 * {@code properties} 注入等价于环境变量 {@code DELIVERY_HEARTBEAT_DEDUPE_SECONDS=1} 的配置，
 * 单独起上下文、单独建库（{@code delivery_it_dedupe}，不碰其它 IT 库）跑真库往返。</p>
 *
 * <p><b>断言</b>：首次心跳 {@code 200}（轨迹 1 点）→ 紧随其后的第二次心跳 {@code 429 + 2004}，
 * 且轨迹点数仍为 1（不追加）；并断言 {@link DeliveryProperties#heartbeatDedupeSeconds()} 确实是 1，
 * 证明窗口来自属性注入而不是巧合。</p>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_dedupe?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token",
        "delivery.heartbeat-dedupe-seconds=1",
        "delivery.rider-loc-ttl-seconds=60"
})
@AutoConfigureMockMvc
class HeartbeatDedupeWindowMysqlTest {

    /** 集成测试专用库（每次运行重建）；与 rider / order 等 IT 库互不干扰。 */
    private static final String DATABASE = "delivery_it_dedupe";

    /** 建库连接（不带库名）：Hikari 建池即取连接，故库必须先存在。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final String HEARTBEAT_PATH = "/delivery/rider/location";

    private static final String ORDER_ID = "D-IT-DD-1";

    private static final String RIDER_ID = "r_20260901002";

    private static final long CONSUMER_ID = 2001L;

    private static final long RIDER_ACCOUNT_ID = 9101L;

    static {
        if ("true".equalsIgnoreCase(System.getenv("DELIVERY_IT_MYSQL"))) {
            try (Connection connection = DriverManager.getConnection(SERVER_URL, "root", "");
                 Statement statement = connection.createStatement()) {
                statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
                statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
            } catch (SQLException e) {
                throw new ExceptionInInitializerError(e);
            }
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private DeliveryOrderMapper orderMapper;

    @Autowired
    private DeliveryTrackMapper trackMapper;

    @Autowired
    private DeliveryProperties properties;

    @Autowired
    private StringRedisOps stringRedisOps;

    @Autowired
    private DataSource dataSource;

    private JdbcTemplate jdbc;

    @BeforeEach
    void cleanState() {
        jdbc = new JdbcTemplate(dataSource);
        jdbc.update("DELETE FROM delivery_track_anchor");
        jdbc.update("DELETE FROM delivery_track");
        jdbc.update("DELETE FROM delivery_order_event");
        jdbc.update("DELETE FROM delivery_order");
        if (stringRedisOps instanceof InMemoryStringRedisOps inMemory) {
            inMemory.clear();
        }
    }

    @Test
    @DisplayName("G4 去重窗口=1s（等价 DELIVERY_HEARTBEAT_DEDUPE_SECONDS=1）：第二次心跳 429 + 2004，轨迹点数不变")
    void oneSecondWindowRejectsSecondHeartbeat() throws Exception {
        assertThat(properties.heartbeatDedupeSeconds())
                .as("属性注入必须生效（否则本用例只是把 60s 场景换个名字）")
                .isEqualTo(1L);
        insertOrder();

        heartbeat("114.511", "38.042")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0));
        assertThat(trackMapper.countByOrderId(ORDER_ID)).as("首次心跳入链 1 点").isEqualTo(1);

        heartbeat("114.512", "38.043")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value(2004));

        assertThat(trackMapper.countByOrderId(ORDER_ID))
                .as("1 秒窗口内的第二次心跳不得追加轨迹点").isEqualTo(1);
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID))
                .as("被限流的心跳不得覆盖实时位置")
                .contains("114.511000");
    }

    /** 直插一张配送单（绕过内部建单，只验心跳去重）；金额两列走库默认 0.00。 */
    private void insertOrder() {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(ORDER_ID);
        order.setTradeOrderId("O-IT-" + ORDER_ID);
        order.setConsumerId(CONSUMER_ID);
        order.setMerchantId("m_it");
        order.setMerchantPickupLng(new BigDecimal("114.510000"));
        order.setMerchantPickupLat(new BigDecimal("38.040000"));
        order.setMerchantPickupDetail("测试取货点");
        order.setAddressLng(new BigDecimal("114.520000"));
        order.setAddressLat(new BigDecimal("38.050000"));
        order.setAddressDetail("测试收货地址");
        order.setItems("[{\"itemId\":\"item_it\",\"qty\":1}]");
        order.setStatus("DELIVERING");
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(RIDER_ACCOUNT_ID);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS));
        assertThat(orderMapper.insert(order)).isEqualTo(1);
    }

    private org.springframework.test.web.servlet.ResultActions heartbeat(String lng, String lat)
            throws Exception {
        String body = "{\"orderId\":\"" + ORDER_ID + "\",\"lng\":" + lng
                + ",\"lat\":" + lat + ",\"at\":\"2026-11-30T12:00:00Z\"}";
        return mockMvc.perform(post(HEARTBEAT_PATH)
                .contentType(MediaType.APPLICATION_JSON)
                .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                .content(body));
    }
}