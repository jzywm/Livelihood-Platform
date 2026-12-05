package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.order.DeliveryOrderCreationService;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.dto.DeliveryItemRequest;
import com.msz.delivery.pojo.dto.DeliveryPointRequest;
import com.msz.delivery.pojo.dto.InternalOrderCreateRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 任务 4.1 / 4.2 / 4.3 的<b>真库</b>验收（MySQL 3307，root 空口令；父 agent 裁决 R3）。
 *
 * <p><b>默认跳过</b>：设 {@code DELIVERY_IT_MYSQL=true} 启用（与 {@code TRADE_IT_MYSQL} 同口径）。
 * 每次运行重建独立库 {@code delivery_it_order}（不碰 {@code delivery_it} / {@code delivery_it_boot}），
 * 再用生产迁移脚本 {@code classpath:db/migration} 跑 Flyway，因此「配送单总数」断言从 0 起算。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ul>
 *   <li>4.1 四个分支：内部 Token 缺失 → 401+2001；缺 {@code Idempotency-Key} → 400+1001；
 *       同一 {@code tradeOrderId} 重放（同键/换键）→ 返回首单且总数仍为 1；
 *       同键不同 {@code tradeOrderId} → 409+3008；</li>
 *   <li>4.2 成功：{@code delivery_order.status=DELIVERING}、{@code rider_id} 演示值、
 *       事件表恰一条 {@code STATUS_CHANGE}（{@code operator_type=SYSTEM}、{@code reason} 注明演示口径）；
 *       回滚：真实事务内两表各 1 行，{@code setRollbackOnly} 后两表都无行；</li>
 *   <li>4.3 三条坐标校验：缺取货点经度 / 缺收货点纬度 / 经纬度越界 → 400+1001 且配送单总数为 0。</li>
 * </ul>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_order?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token"
})
@AutoConfigureMockMvc
class InternalOrderMysqlTest {

    /** 集成测试专用库（每次运行重建）；与本组其他 IT 库互不干扰。 */
    private static final String DATABASE = "delivery_it_order";

    /** 建库连接（不带库名）：Hikari 建池即取连接，故库必须先存在。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final String PATH = "/delivery/internal/orders";

    private static final String TOKEN_HEADER = "X-Internal-Token";

    private static final String KEY_HEADER = "Idempotency-Key";

    private static final String TOKEN = "it-internal-token";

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
    private DeliveryOrderCreationService creationService;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private StringRedisOps stringRedisOps;

    private JdbcTemplate jdbc;

    @BeforeEach
    void cleanState() {
        jdbc = new JdbcTemplate(dataSource);
        jdbc.update("DELETE FROM delivery_order_event");
        jdbc.update("DELETE FROM delivery_order");
        if (stringRedisOps instanceof InMemoryStringRedisOps inMemory) {
            inMemory.clear();
        }
    }

    // ── 4.1 鉴权 / 缺幂等键 ─────────────────────────────────────────────────

    @Test
    @DisplayName("4.1 缺 X-Internal-Token → 401 + 2001，且不落单（总数为 0）")
    void missingInternalTokenIsRejectedWithoutRow() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(KEY_HEADER, "it-key-401")
                        .content(body("O-IT-INT-401")))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        assertThat(orderMapper.countAll()).as("鉴权失败不得写库").isZero();
        assertThat(eventCount()).isZero();
    }

    @Test
    @DisplayName("4.1 缺 Idempotency-Key → 400 + 1001，且不落单")
    void missingIdempotencyKeyIsRejectedWithoutRow() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .content(body("O-IT-INT-400")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(orderMapper.countAll()).isZero();
    }

    // ── 4.1 重放：首单 + 总数 1 ─────────────────────────────────────────────

    @Test
    @DisplayName("4.1 同一 tradeOrderId 重放（同键再换键）→ 返回首次 orderId，配送单总数保持 1、事件仍 1 条")
    void replayKeepsSingleOrder() throws Exception {
        String firstOrderId = create("O-IT-INT-REPLAY", "it-key-replay", 200);
        assertThat(orderMapper.countAll()).isEqualTo(1);
        assertThat(eventCount()).as("首次建单恰一条 STATUS_CHANGE").isEqualTo(1);

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-replay")
                        .content(body("O-IT-INT-REPLAY")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orderId").value(firstOrderId))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-replay-other")
                        .content(body("O-IT-INT-REPLAY")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orderId").value(firstOrderId));

        assertThat(orderMapper.countAll()).as("重放不得产生第二张配送单").isEqualTo(1);
        assertThat(eventCount()).as("重放不得补写第二条事件").isEqualTo(1);
        assertThat(orderMapper.selectByTradeOrderId("O-IT-INT-REPLAY").getOrderId())
                .isEqualTo(firstOrderId);
    }

    // ── 4.1 同键不同意图：409 + 3008 ────────────────────────────────────────

    @Test
    @DisplayName("4.1 同一 Idempotency-Key 换 tradeOrderId → 409 + 3008，第二张单不落库（总数 1）")
    void sameKeyDifferentIntentIsConflict() throws Exception {
        create("O-IT-INT-KEY-A", "it-key-shared", 200);

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-shared")
                        .content(body("O-IT-INT-KEY-B")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value(3008));

        assertThat(orderMapper.countAll()).as("冲突不得落第二张单").isEqualTo(1);
        assertThat(orderMapper.selectByTradeOrderId("O-IT-INT-KEY-B")).isNull();
    }

    // ── 4.2 成功建单：DELIVERING + 一条系统事件 ─────────────────────────────

    @Test
    @DisplayName("4.2 首次建单 → 200/DELIVERING；订单行为 DELIVERING + 演示 rider_id；"
            + "事件表恰 1 条 STATUS_CHANGE（SYSTEM，reason 注明演示口径，金额两列 0.00）")
    void firstCreateWritesDeliveringOrderAndExactlyOneSystemEvent() throws Exception {
        String orderId = create("O-IT-INT-OK", "it-key-ok", 200);

        assertThat(orderMapper.countAll()).as("只产生一张配送单").isEqualTo(1);
        DeliveryOrderEntity stored = orderMapper.selectByTradeOrderId("O-IT-INT-OK");
        assertThat(stored).isNotNull();
        assertThat(stored.getOrderId()).isEqualTo(orderId);
        assertThat(stored.getStatus()).isEqualTo("DELIVERING");
        assertThat(stored.getRiderId()).isEqualTo(DeliveryOrderCreationService.DEMO_RIDER_ID);
        assertThat(stored.getRiderAccountId()).isEqualTo(20001L);
        assertThat(stored.getConsumerId()).isEqualTo(10001L);
        assertThat(stored.getMerchantId()).isEqualTo("m_20260825001");
        assertThat(stored.getMerchantPickupLng()).isEqualByComparingTo("114.510000");
        assertThat(stored.getAddressLat()).isEqualByComparingTo("38.042000");
        assertThat(stored.getTotalAmount()).as("R4/R-01：金额占位 0.00").isEqualByComparingTo("0.00");
        assertThat(stored.getDeliveryFee()).isEqualByComparingTo("0.00");

        List<DeliveryOrderEventEntity> events = eventMapper.selectByOrderId(orderId);
        assertThat(events).as("成功建单事件恰一条").hasSize(1);
        DeliveryOrderEventEntity event = events.get(0);
        assertThat(event.getAction()).isEqualTo("STATUS_CHANGE");
        assertThat(event.getOperatorType()).isEqualTo("SYSTEM");
        assertThat(event.getFromStatus()).isNull();
        assertThat(event.getToStatus()).isEqualTo("DELIVERING");
        assertThat(event.getReason()).isEqualTo("演示口径：跳过支付/接单/备货，见 P-34");
        assertThat(event.getOccurredAt()).isNotNull();

        String storedReason = jdbc.queryForObject(
                "SELECT reason FROM delivery_order_event WHERE order_id = ?", String.class, orderId);
        assertThat(storedReason).as("入库文案（utf8mb4）与契约口径逐字一致")
                .isEqualTo("演示口径：跳过支付/接单/备货，见 P-34");
    }

    // ── 4.2 事务回滚：两表都无写入 ──────────────────────────────────────────

    @Test
    @DisplayName("4.2 真实事务回滚：事务内两表各 1 行，setRollbackOnly 后两表都没有该单的写入")
    void rollbackLeavesNoRowsInEitherTable() {
        InternalOrderCreateRequest request = request("O-IT-INT-ROLLBACK");
        AtomicReference<String> orderId = new AtomicReference<>();
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);

        transaction.executeWithoutResult(operation -> {
            DeliveryOrderEntity created = creationService.create(request, "it-key-rollback");
            orderId.set(created.getOrderId());

            assertThat(orderMapper.countAll()).as("事务内订单可见").isEqualTo(1);
            assertThat(eventMapper.countByOrderId(created.getOrderId())).as("事务内事件可见").isEqualTo(1);

            operation.setRollbackOnly();
        });

        assertThat(orderId.get()).isNotNull();
        assertThat(orderMapper.countAll()).as("回滚后 delivery_order 无写入").isZero();
        assertThat(eventMapper.countByOrderId(orderId.get())).as("回滚后 delivery_order_event 无写入").isZero();
        assertThat(eventCount()).isZero();
        assertThat(orderMapper.selectByTradeOrderId("O-IT-INT-ROLLBACK")).isNull();
    }

    // ── 4.3 坐标校验：400 + 1001 且不落单 ───────────────────────────────────

    @Test
    @DisplayName("4.3 缺取货点经度 → 400 + 1001，不落单")
    void missingPickupLngIsRejected() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-lng")
                        .content(body("O-IT-INT-NO-PICKUP-LNG", "{\"detail\":\"裕华区 XX 商铺\",\"lat\":38.04}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(orderMapper.countAll()).isZero();
        assertThat(eventCount()).isZero();
    }

    @Test
    @DisplayName("4.3 缺收货点纬度 → 400 + 1001，不落单")
    void missingAddressLatIsRejected() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-lat")
                        .content("""
                                {"tradeOrderId":"O-IT-INT-NO-ADDR-LAT","consumerId":10001,
                                 "merchantId":"m_20260825001","riderAccountId":20001,
                                 "merchantPickup":{"detail":"裕华区 XX 商铺","lng":114.51,"lat":38.04},
                                 "address":{"detail":"裕华区 XX 路 88 号","lng":114.511},
                                 "items":[{"itemId":"item_20260901001","qty":1}]}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(orderMapper.countAll()).isZero();
    }

    @Test
    @DisplayName("4.3 经纬度越界（经度 180.5 / 纬度 -90.5）→ 400 + 1001，不落单")
    void outOfRangeCoordinatesAreRejected() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-range-lng")
                        .content(body("O-IT-INT-RANGE-LNG",
                                "{\"detail\":\"裕华区 XX 商铺\",\"lng\":180.5,\"lat\":38.04}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, "it-key-range-lat")
                        .content(body("O-IT-INT-RANGE-LAT",
                                "{\"detail\":\"裕华区 XX 商铺\",\"lng\":114.51,\"lat\":-90.5}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(orderMapper.countAll()).isZero();
    }

    // ── 工具 ─────────────────────────────────────────────────────────────────

    /** POST 建单并按期望状态取回 {@code data.orderId}。 */
    private String create(String tradeOrderId, String idempotencyKey, int expectedStatus) throws Exception {
        String json = mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(TOKEN_HEADER, TOKEN)
                        .header(KEY_HEADER, idempotencyKey)
                        .content(body(tradeOrderId)))
                .andExpect(status().is(expectedStatus))
                .andReturn().getResponse().getContentAsString();
        return com.jayway.jsonpath.JsonPath.read(json, "$.data.orderId");
    }

    private long eventCount() {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM delivery_order_event", Long.class);
        return count == null ? 0L : count;
    }

    private static String body(String tradeOrderId) {
        return body(tradeOrderId,
                "{\"detail\":\"裕华区 XX 商铺\",\"lng\":114.51,\"lat\":38.04}");
    }

    /** 建单报文（{@code pickupOverride} 用于构造缺字段/越界的取货点）。 */
    private static String body(String tradeOrderId, String pickup) {
        return """
                {"tradeOrderId":"%s","consumerId":10001,"merchantId":"m_20260825001",
                 "riderAccountId":20001,
                 "merchantPickup":%s,
                 "address":{"detail":"裕华区 XX 路 88 号","lng":114.511,"lat":38.042},
                 "items":[{"itemId":"item_20260901001","qty":1}]}
                """.formatted(tradeOrderId, pickup);
    }

    private static InternalOrderCreateRequest request(String tradeOrderId) {
        return new InternalOrderCreateRequest(tradeOrderId, 10001L, "m_20260825001", 20001L,
                new DeliveryPointRequest("裕华区 XX 商铺", new BigDecimal("114.51"), new BigDecimal("38.04")),
                new DeliveryPointRequest("裕华区 XX 路 88 号", new BigDecimal("114.511"), new BigDecimal("38.042")),
                List.of(new DeliveryItemRequest("item_20260901001", 1)));
    }
}