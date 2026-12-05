package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
 * 任务 7.1 / 7.2 的<b>真库</b>验收（MySQL 3307，root 空口令；父 agent 裁决 R3）。
 *
 * <p><b>默认跳过</b>：设 {@code DELIVERY_IT_MYSQL=true} 启用（与 {@code RiderLocationMysqlTest}、
 * {@code InternalOrderMysqlTest} 同口径）。每次运行重建独立库 {@code delivery_it_status}，
 * 用生产迁移脚本 {@code classpath:db/migration} 跑 Flyway；围栏半径取默认 200m
 * （{@code delivery.geofence-radius-m=200}）。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ul>
 *   <li>7.1 围栏内 {@code PICKUP}：{@code 200}、状态仍 {@code DELIVERING}、事件一条
 *       {@code RIDER_PICKUP}（{@code from/to=DELIVERING}、{@code operator_type=RIDER}）；</li>
 *   <li>7.1 围栏内 {@code DELIVERED}：{@code 200}、状态 {@code DELIVERED}、事件一条
 *       {@code RIDER_DELIVER}；</li>
 *   <li>7.1 围栏外：{@code 422 + 3007 + GEOFENCE_FAILED}，状态与事件行数都不变；</li>
 *   <li>7.1 非本单骑手：{@code 403 + 2002}，状态不变、事件 0 条；</li>
 *   <li>7.1 非法动作 / 非 {@code DELIVERING}：{@code 422 + 3007 + STATUS_NOT_ALLOWED}；</li>
 *   <li>7.2 端到端：送达后买家查 {@code rider-location} → {@code 422 + 3007 +
 *       LOCATION_NOT_VISIBLE}、响应体不含经纬度，且 Redis {@code current_order_id} 已清空。</li>
 * </ul>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_status?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token",
        "delivery.geofence-radius-m=200",
        "delivery.heartbeat-dedupe-seconds=1",
        "delivery.rider-loc-ttl-seconds=60"
})
@AutoConfigureMockMvc
class RiderOrderStatusMysqlTest {

    /** 集成测试专用库（每次运行重建）；与 4/5 组的 {@code delivery_it_*} 互不干扰。 */
    private static final String DATABASE = "delivery_it_status";

    /** 建库连接（不带库名）：Hikari 建池即取连接，故库必须先存在。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final String RIDER_ID = "r_20260901001";

    private static final long CONSUMER_ID = 1001L;

    private static final long RIDER_ACCOUNT_ID = 9001L;

    private static final String PICKUP_LNG = "116.397128";
    private static final String PICKUP_LAT = "39.916527";
    private static final String ADDRESS_LNG = "116.407526";
    private static final String ADDRESS_LAT = "39.904030";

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
    @DisplayName("7.1 围栏内 PICKUP → 200，状态仍 DELIVERING，事件一条 RIDER_PICKUP")
    void pickupInsideGeofenceKeepsDeliveringAndWritesEvent() throws Exception {
        insertOrder("D-IT-ST-1", "DELIVERING");
        heartbeat("D-IT-ST-1", PICKUP_LNG, PICKUP_LAT).andExpect(status().isOk());

        report("D-IT-ST-1", "PICKUP", RIDER_ACCOUNT_ID)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-IT-ST-1"))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        assertThat(statusOf("D-IT-ST-1")).as("取货不改变状态").isEqualTo("DELIVERING");
        List<DeliveryOrderEventEntity> events = eventMapper.selectByOrderId("D-IT-ST-1");
        assertThat(events).hasSize(1);
        DeliveryOrderEventEntity event = events.get(0);
        assertThat(event.getAction()).isEqualTo("RIDER_PICKUP");
        assertThat(event.getFromStatus()).isEqualTo("DELIVERING");
        assertThat(event.getToStatus()).isEqualTo("DELIVERING");
        assertThat(event.getOperatorType()).isEqualTo("RIDER");
        assertThat(event.getOperatorId()).isEqualTo(Long.toString(RIDER_ACCOUNT_ID));
        assertThat(event.getReason()).isNotBlank();
    }

    @Test
    @DisplayName("7.1/7.2 围栏内 DELIVERED → 200 + DELIVERED + RIDER_DELIVER；送达后买家 422 LOCATION_NOT_VISIBLE 且 current_order_id 清空")
    void deliveredInsideGeofenceCutsBuyerLocation() throws Exception {
        insertOrder("D-IT-ST-2", "DELIVERING");
        heartbeat("D-IT-ST-2", ADDRESS_LNG, ADDRESS_LAT).andExpect(status().isOk());
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID))
                .contains("\"current_order_id\":\"D-IT-ST-2\"");

        report("D-IT-ST-2", "DELIVERED", RIDER_ACCOUNT_ID)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.status").value("DELIVERED"));

        assertThat(statusOf("D-IT-ST-2")).isEqualTo("DELIVERED");
        List<DeliveryOrderEventEntity> events = eventMapper.selectByOrderId("D-IT-ST-2");
        assertThat(events).hasSize(1);
        assertThat(events.get(0).getAction()).isEqualTo("RIDER_DELIVER");
        assertThat(events.get(0).getFromStatus()).isEqualTo("DELIVERING");
        assertThat(events.get(0).getToStatus()).isEqualTo("DELIVERED");
        assertThat(events.get(0).getOperatorType()).isEqualTo("RIDER");

        // 7.2 端到端：送达后买家查实时位置走 5.3 既有闸门 → 422 + 3007 + LOCATION_NOT_VISIBLE
        mockMvc.perform(get("/delivery/orders/D-IT-ST-2/rider-location")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("LOCATION_NOT_VISIBLE"))
                .andExpect(content().string(not(containsString(ADDRESS_LNG))))
                .andExpect(content().string(not(containsString(ADDRESS_LAT))));

        // 7.2 联动：Redis current_order_id 清空，位置字段保留
        String stored = stringRedisOps.get("rider:loc:" + RIDER_ID);
        assertThat(stored).as("送达后 current_order_id 必须清空").doesNotContain("current_order_id");
        assertThat(stored).as("经纬度仍保留，可见性由状态闸门切断").contains(ADDRESS_LNG);
    }

    @Test
    @DisplayName("7.1 围栏外 DELIVERED → 422 + 3007 + GEOFENCE_FAILED，状态 DELIVERING、事件 0 条")
    void geofenceOutsideRejectedKeepsStateAndEvents() throws Exception {
        insertOrder("D-IT-ST-3", "DELIVERING");
        // 骑手停在取货点（距送达点约 1.6km），却上报送达
        heartbeat("D-IT-ST-3", PICKUP_LNG, PICKUP_LAT).andExpect(status().isOk());

        report("D-IT-ST-3", "DELIVERED", RIDER_ACCOUNT_ID)
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("GEOFENCE_FAILED"));

        assertThat(statusOf("D-IT-ST-3")).isEqualTo("DELIVERING");
        assertThat(eventMapper.countByOrderId("D-IT-ST-3")).as("围栏拒绝不得写事件").isZero();
    }

    @Test
    @DisplayName("7.1/R19 非本单骑手 → 403 + 2002，状态不变、事件 0 条")
    void nonRiderRejectedWithoutWrites() throws Exception {
        insertOrder("D-IT-ST-4", "DELIVERING");
        heartbeat("D-IT-ST-4", PICKUP_LNG, PICKUP_LAT).andExpect(status().isOk());

        report("D-IT-ST-4", "PICKUP", 9999L)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002));

        assertThat(statusOf("D-IT-ST-4")).isEqualTo("DELIVERING");
        assertThat(eventMapper.countByOrderId("D-IT-ST-4")).isZero();
    }

    @Test
    @DisplayName("7.1 非法动作 → 422 + 3007 + STATUS_NOT_ALLOWED，状态与事件不变")
    void illegalActionRejected() throws Exception {
        insertOrder("D-IT-ST-5", "DELIVERING");
        heartbeat("D-IT-ST-5", PICKUP_LNG, PICKUP_LAT).andExpect(status().isOk());

        report("D-IT-ST-5", "ACCEPT", RIDER_ACCOUNT_ID)
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        assertThat(statusOf("D-IT-ST-5")).isEqualTo("DELIVERING");
        assertThat(eventMapper.countByOrderId("D-IT-ST-5")).isZero();
    }

    @Test
    @DisplayName("7.1 已送达订单再上报 → 422 + 3007 + STATUS_NOT_ALLOWED，事件 0 条")
    void deliveredOrderRejectsFurtherReports() throws Exception {
        insertOrder("D-IT-ST-6", "DELIVERED");

        report("D-IT-ST-6", "DELIVERED", RIDER_ACCOUNT_ID)
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        assertThat(eventMapper.countByOrderId("D-IT-ST-6")).isZero();
    }

    @Test
    @DisplayName("R19 缺 X-User-Id → 401 + 2001，不触库")
    void missingUserIdIsUnauthorized() throws Exception {
        insertOrder("D-IT-ST-7", "DELIVERING");

        mockMvc.perform(post("/delivery/rider/orders/D-IT-ST-7/status")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        assertThat(eventMapper.countByOrderId("D-IT-ST-7")).isZero();
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** 骑手位置心跳（5.1 已交付接口）：为围栏校验准备「骑手最近位置」。 */
    private ResultActions heartbeat(String orderId, String lng, String lat) throws Exception {
        return mockMvc.perform(post("/delivery/rider/location")
                .contentType(MediaType.APPLICATION_JSON)
                .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                .content("{\"orderId\":\"" + orderId + "\",\"lng\":" + lng + ",\"lat\":" + lat
                        + ",\"at\":\"2026-12-01T00:00:00Z\"}"));
    }

    /** 骑手取货/送达上报（本组被测接口）。 */
    private ResultActions report(String orderId, String action, long actorId) throws Exception {
        return mockMvc.perform(post("/delivery/rider/orders/" + orderId + "/status")
                .contentType(MediaType.APPLICATION_JSON)
                .header("X-User-Id", Long.toString(actorId))
                .content("{\"action\":\"" + action + "\"}"));
    }

    private String statusOf(String orderId) {
        return orderMapper.selectByOrderId(orderId).getStatus();
    }

    /** 直插一张配送单（绕过内部建单，专注本组行为）；金额两列走库默认 0.00（R4）。 */
    private void insertOrder(String orderId, String status) {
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
        order.setStatus(status);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(RIDER_ACCOUNT_ID);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS));
        assertThat(orderMapper.insert(order)).isEqualTo(1);
    }
}