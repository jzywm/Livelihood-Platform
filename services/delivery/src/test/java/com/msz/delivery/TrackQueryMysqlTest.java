package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.evidence.HashChainService;
import com.msz.delivery.application.track.TrackChainWriter;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.stream.Stream;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * 任务 6.1 / 6.2 / 6.3 的<b>真库</b>验收（MySQL 3307，root 空口令；父 agent 裁决 R3）。
 *
 * <p><b>默认跳过</b>：设 {@code DELIVERY_IT_MYSQL=true} 启用（与 {@code RiderLocationMysqlTest}
 * 同口径）。每次运行重建独立库 {@code delivery_it_track}（不碰其他组的 {@code delivery_it_rider} /
 * {@code delivery_it_order} / {@code delivery_it_boot}），用生产迁移脚本
 * {@code classpath:db/migration} 跑 Flyway，因此本类同时验证 §6.3/§7.3 的列与索引能被新 SQL 命中。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ul>
 *   <li>6.1 三点 + {@code limit=2}：首段 2 点 {@code hasMore=true}，{@code nextCursor} 取到第 3 点
 *       {@code hasMore=false}；两段拼接等于库内三点（不重复、不丢点）；</li>
 *   <li>6.1 无轨迹：{@code 200} + {@code points=[]} + {@code hasMore=false}；</li>
 *   <li>6.1 {@code hash}/{@code chainTail}/{@code chainHead}：链尾等于锚点 {@code last_hash}、
 *       等于最后一点哈希；链头等于创世哈希；</li>
 *   <li>6.2 非本单买家：{@code 403 + 2002}，响应体不含 {@code points}/{@code hash}/{@code chainTail}
 *       与任何经纬度；</li>
 *   <li>6.3 传 {@code ?month=1999-01} 等错误参数：仍返回正确轨迹（按订单 {@code created_at} 定位）。</li>
 * </ul>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_track?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token",
        "delivery.heartbeat-dedupe-seconds=1",
        "delivery.rider-loc-ttl-seconds=60"
})
@AutoConfigureMockMvc
class TrackQueryMysqlTest {

    /** 本组集成测试专用库（每次运行重建）；与其他组的 IT 库互不干扰。 */
    private static final String DATABASE = "delivery_it_track";

    /** 建库连接（不带库名）：Hikari 建池即取连接，故库必须先存在。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final long CONSUMER_ID = 1001L;

    private static final long RIDER_ACCOUNT_ID = 9001L;

    private static final String RIDER_ID = "r_20260901001";

    private static final String ORDER_ID = "D-IT-TRK-1";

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
    private DeliveryTrackAnchorMapper anchorMapper;

    @Autowired
    private TrackChainWriter trackChainWriter;

    @Autowired
    private HashChainService hashChainService;

    @Autowired
    private DataSource dataSource;

    private JdbcTemplate jdbc;

    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void cleanState() {
        jdbc = new JdbcTemplate(dataSource);
        jdbc.update("DELETE FROM delivery_track_anchor");
        jdbc.update("DELETE FROM delivery_track");
        jdbc.update("DELETE FROM delivery_order_event");
        jdbc.update("DELETE FROM delivery_order");
    }

    @Test
    @DisplayName("6.1 真库 3 点 + limit=2：首段 2 点 hasMore=true，nextCursor 取第 3 点且 hasMore=false")
    void threePointsPagedByCursor() throws Exception {
        DeliveryOrderEntity order = insertOrder();
        appendThreePoints(order);

        MvcResult firstPage = mockMvc.perform(get("/delivery/orders/" + ORDER_ID + "/track")
                        .param("limit", "2")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value(ORDER_ID))
                .andExpect(jsonPath("$.data.points.length()").value(2))
                .andExpect(jsonPath("$.data.hasMore").value(true))
                .andExpect(jsonPath("$.data.points[0].hash").isNotEmpty())
                .andExpect(jsonPath("$.data.nextCursor").isNotEmpty())
                .andExpect(jsonPath("$.data.hash").isNotEmpty())
                .andExpect(jsonPath("$.data.chainTail").isNotEmpty())
                .andExpect(jsonPath("$.data.chainHead").value(hashChainService.genesisHash()))
                .andReturn();

        JsonNode firstBody = json.readTree(firstPage.getResponse().getContentAsString(StandardCharsets.UTF_8));
        String nextCursor = firstBody.path("data").path("nextCursor").asText();

        MvcResult secondPage = mockMvc.perform(get("/delivery/orders/" + ORDER_ID + "/track")
                        .param("limit", "2")
                        .param("cursor", nextCursor)
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.points.length()").value(1))
                .andExpect(jsonPath("$.data.hasMore").value(false))
                .andExpect(jsonPath("$.data.nextCursor").doesNotExist())
                .andReturn();

        List<String> storedHashes = trackMapper.selectByOrderId(ORDER_ID).stream()
                .map(DeliveryTrackEntity::getHash).toList();
        List<String> pagedHashes = Stream.concat(hashesOf(firstBody).stream(),
                        hashesOf(json.readTree(secondPage.getResponse()
                                .getContentAsString(StandardCharsets.UTF_8))).stream())
                .toList();
        assertThat(pagedHashes).as("分段拼接必须等于库内三点，不重复、不丢点")
                .containsExactlyElementsOf(storedHashes);
        assertThat(firstBody.path("data").path("hash").asText())
                .as("TrackResult.hash 与 chainTail 都取链尾")
                .isEqualTo(anchor(order).getLastHash())
                .isEqualTo(storedHashes.get(storedHashes.size() - 1));
    }

    @Test
    @DisplayName("6.1 真库无轨迹 → 200 + points=[] + hasMore=false（不是 404）")
    void emptyTrackReturnsOk() throws Exception {
        insertOrder();

        mockMvc.perform(get("/delivery/orders/" + ORDER_ID + "/track")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.points").isArray())
                .andExpect(jsonPath("$.data.points.length()").value(0))
                .andExpect(jsonPath("$.data.hasMore").value(false))
                .andExpect(jsonPath("$.data.nextCursor").doesNotExist())
                .andExpect(jsonPath("$.data.chainTail").doesNotExist());
    }

    @Test
    @DisplayName("6.2 真库非本单买家 → 403 + 2002，响应体不含 points/hash/chainTail 与经纬度")
    void otherBuyerIsForbiddenWithoutTrackFields() throws Exception {
        DeliveryOrderEntity order = insertOrder();
        appendThreePoints(order);

        mockMvc.perform(get("/delivery/orders/" + ORDER_ID + "/track")
                        .header("X-User-Id", "2002"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002))
                .andExpect(content().string(not(containsString("points"))))
                .andExpect(content().string(not(containsString("chainTail"))))
                .andExpect(content().string(not(containsString("chainHead"))))
                .andExpect(content().string(not(containsString("hash"))))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))));
    }

    @Test
    @DisplayName("6.3 真库传错误月份/时间参数 → 仍返回正确轨迹（按订单 created_at 定位）")
    void clientMonthParameterIsIgnored() throws Exception {
        DeliveryOrderEntity order = insertOrder();
        appendThreePoints(order);

        mockMvc.perform(get("/delivery/orders/" + ORDER_ID + "/track")
                        .header("X-User-Id", Long.toString(CONSUMER_ID))
                        .param("month", "1999-01")
                        .param("date", "1999-01-15")
                        .param("from", "1999-01-01T00:00:00Z")
                        .param("to", "1999-01-31T23:59:59Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.points.length()").value(3))
                .andExpect(jsonPath("$.data.hasMore").value(false))
                .andExpect(jsonPath("$.data.points[2].hash")
                        .value(trackMapper.selectByOrderId(ORDER_ID).get(2).getHash()));
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** 直插一张配送单（金额两列走库默认 0.00，R4）；创建时间为 UTC 墙钟毫秒。 */
    private DeliveryOrderEntity insertOrder() {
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
        return order;
    }

    /** 走生产写入口追加 3 个点（坐标互异，避免「相邻重复点不入链」）。 */
    private void appendThreePoints(DeliveryOrderEntity order) {
        trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.511"), new BigDecimal("38.042"));
        trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.512"), new BigDecimal("38.043"));
        trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.513"), new BigDecimal("38.044"));
        assertThat(trackMapper.countByOrderId(ORDER_ID)).isEqualTo(3);
    }

    private DeliveryTrackAnchorEntity anchor(DeliveryOrderEntity order) {
        return anchorMapper.selectByOrderIdAndMonth(ORDER_ID,
                TrackChainWriter.monthOf(order.getCreatedAt()));
    }

    private static List<String> hashesOf(JsonNode body) {
        List<String> hashes = new java.util.ArrayList<>();
        body.path("data").path("points").forEach(point -> hashes.add(point.path("hash").asText()));
        return hashes;
    }
}