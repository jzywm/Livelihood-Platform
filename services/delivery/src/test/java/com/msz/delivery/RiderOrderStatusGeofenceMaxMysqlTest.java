package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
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
import org.springframework.test.web.servlet.ResultActions;

/**
 * 任务 7.3「围栏半径可配」的 <b>极大值</b> 走向：{@code DELIVERY_GEOFENCE_RADIUS_M=100000000}
 * （Spring 关系绑定键 {@code delivery.geofence-radius-m=100000000}）。
 *
 * <p><b>语义</b>：半径大到覆盖任意两点距离时，{@code PICKUP} 与 {@code DELIVERED} 都应放行——
 * 证明阈值确实取自配置、不是写死的 200m。本用例让骑手停在距取货点约 1km、距送达点约 1.2km 的位置，
 * 两个动作仍 {@code 200} 并各自写事件。</p>
 *
 * <p><b>默认跳过</b>：设 {@code DELIVERY_IT_MYSQL=true} 启用；独立库 {@code delivery_it_geo_max}。</p>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_geo_max?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token",
        "delivery.geofence-radius-m=100000000",
        "delivery.heartbeat-dedupe-seconds=1",
        "delivery.rider-loc-ttl-seconds=60"
})
@AutoConfigureMockMvc
class RiderOrderStatusGeofenceMaxMysqlTest {

    private static final String DATABASE = "delivery_it_geo_max";

    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final String RIDER_ID = "r_20260901001";

    private static final long CONSUMER_ID = 1001L;

    private static final long RIDER_ACCOUNT_ID = 9001L;

    private static final String PICKUP_LNG = "116.397128";
    private static final String PICKUP_LAT = "39.916527";
    private static final String ADDRESS_LNG = "116.407526";
    private static final String ADDRESS_LAT = "39.904030";

    /** 距取货点约 1km（北纬 39.9°，0.0117° 经度 ≈ 1km）：默认 200m 下必拒，极大半径下必须放行。 */
    private static final String FAR_LNG = "116.408828";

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
    private DeliveryOrderEventMapper eventMapper;

    @Autowired
    private StringRedisOps stringRedisOps;

    @Autowired
    private DataSource dataSource;

    @BeforeEach
    void cleanState() {
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        jdbc.update("DELETE FROM delivery_track_anchor");
        jdbc.update("DELETE FROM delivery_track");
        jdbc.update("DELETE FROM delivery_order_event");
        jdbc.update("DELETE FROM delivery_order");
        if (stringRedisOps instanceof InMemoryStringRedisOps inMemory) {
            inMemory.clear();
        }
    }

    @Test
    @DisplayName("7.3 radius=极大值：距目标点约 1km 的 PICKUP 与 DELIVERED 均 200，状态 DELIVERED、事件两条")
    void hugeRadiusAcceptsFarPositions() throws Exception {
        insertOrder("D-IT-GEOMAX-1");
        heartbeat("D-IT-GEOMAX-1", FAR_LNG, PICKUP_LAT).andExpect(status().isOk());

        report("D-IT-GEOMAX-1", "PICKUP")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        report("D-IT-GEOMAX-1", "DELIVERED")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.status").value("DELIVERED"));

        assertThat(orderMapper.selectByOrderId("D-IT-GEOMAX-1").getStatus()).isEqualTo("DELIVERED");
        List<DeliveryOrderEventEntity> events = eventMapper.selectByOrderId("D-IT-GEOMAX-1");
        assertThat(events).hasSize(2);
        assertThat(events.get(0).getAction()).isEqualTo("RIDER_PICKUP");
        assertThat(events.get(1).getAction()).isEqualTo("RIDER_DELIVER");
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private ResultActions heartbeat(String orderId, String lng, String lat) throws Exception {
        return mockMvc.perform(post("/delivery/rider/location")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"orderId\":\"" + orderId + "\",\"lng\":" + lng + ",\"lat\":" + lat
                                + ",\"at\":\"2026-12-01T00:00:00Z\"}"))
                .andExpect(status().isOk());
    }

    private ResultActions report(String orderId, String action) throws Exception {
        return mockMvc.perform(post("/delivery/rider/orders/" + orderId + "/status")
                .contentType(MediaType.APPLICATION_JSON)
                .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                .content("{\"action\":\"" + action + "\"}"));
    }

    private void insertOrder(String orderId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setTradeOrderId("O-IT-" + orderId);
        order.setConsumerId(CONSUMER_ID);
        order.setMerchantId("m_it");
        order.setMerchantPickupLng(new BigDecimal(PICKUP_LNG));
        order.setMerchantPickupLat(new BigDecimal(PICKUP_LAT));
        order.setMerchantPickupDetail("测试取货点");
        order.setAddressLng(new BigDecimal(ADDRESS_LNG));
        order.setAddressLat(new BigDecimal(ADDRESS_LAT));
        order.setAddressDetail("测试收货地址");
        order.setItems("[{\"itemId\":\"item_it\",\"qty\":1}]");
        order.setStatus("DELIVERING");
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(RIDER_ACCOUNT_ID);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS));
        assertThat(orderMapper.insert(order)).isEqualTo(1);
    }
}