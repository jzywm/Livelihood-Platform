package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.location.RiderLocationQueryService;
import com.msz.delivery.application.location.RiderLocationStore;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.domain.support.GeoDistance;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 5.3 / 5.4 的<b>接入层</b>验收（无真库；实时位置用进程内 Redis 替身，5.4 用注入异常的 fake 存储）。
 *
 * <p>覆盖 spec「买家实时位置授权与送达即切断」四个 Scenario：</p>
 * <ol>
 *   <li>{@code buyerSeesLocationInDeliveringOrder} —— 本单买家在 {@code DELIVERING} 查询 →
 *       {@code 200} + 经纬度 + {@code updatedAt}；任务 3.2 追加字段级校验：{@code dropoff}
 *       （{@code detail}/{@code lng}/{@code lat}）与 {@code distanceMeters} 均返回，且距离与
 *       用<b>响应里的</b>两点经纬度调 {@link GeoDistance#meters(BigDecimal, BigDecimal, BigDecimal,
 *       BigDecimal)} 重算再 {@link Math#round(double)} 的结果一致；</li>
 *   <li>{@code otherBuyerIsForbidden} —— 他人查询 → {@code 403 + 2002}，响应体不含经纬度，
 *       且任务 3.2 要求 {@code dropoff} / {@code distanceMeters} 两个字段名在 JSON 里<b>不存在</b>；</li>
 *   <li>{@code deliveredOrderHidesLocation} —— 送达后 → {@code 422 + 3007} 且
 *       {@code reason=LOCATION_NOT_VISIBLE}，任务 3.2 要求 {@code lng} / {@code lat} /
 *       {@code dropoff} / {@code distanceMeters} 四个字段名在 JSON 里<b>都不存在</b>（不是值为 null）；</li>
 *   <li>{@code cancelledOrderHidesLocation} —— 取消后同样 {@code 422 + 3007}，且与送达<b>同口径切断</b>：
 *       {@code lng} / {@code lat} / {@code dropoff} / {@code distanceMeters} 四个字段名在 JSON 里
 *       <b>都不存在</b>（不是值为 null）；</li>
 * </ol>
 *
 * <p>另覆盖任务 5.4 的读取降级：{@code redisUnavailableDegradesToMessage} —— Redis 读取抛异常时
 * {@code 200 + message=位置暂不可用}、{@code data=null}，<b>不是 500</b>。</p>
 *
 * <p><b>期望值来源</b>（任务 3.2 裁决）：距离的期望值不抄实现常量，一律由响应体回读的两点经纬度
 * 现场调用 {@link GeoDistance#meters(BigDecimal, BigDecimal, BigDecimal, BigDecimal)} 独立算出，
 * 因此「服务端漏算/算错/返回了别的订单的距离」都会被抓到。</p>
 */
class OrderRiderLocationControllerTest {

    private static final String PATH = "/delivery/orders/D-UT-RL-1/rider-location";

    private static final String RIDER_ID = "r_20260901001";

    /** 收货点详情：仅本单买家可见，拒绝分支的响应体里必须连这个字符串都不出现。 */
    private static final String ADDRESS_DETAIL = "裕华区 XX 路 88 号";

    /** 收货点坐标：与骑手快照坐标（114.511 / 38.042）故意不同，距离才是正数、可校验。 */
    private static final BigDecimal ADDRESS_LNG = new BigDecimal("114.503000");

    private static final BigDecimal ADDRESS_LAT = new BigDecimal("38.036000");

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String LOCATION_JSON = """
            {"lng":"114.511000","lat":"38.042000","online_status":"DELIVERING",
             "vehicle_type":"E_BIKE","current_order_id":"D-UT-RL-1",
             "updated_at":"2026-11-30T12:00:00Z"}
            """;

    private DeliveryOrderMapper orderMapper;
    private InMemoryStringRedisOps redisOps;
    private DeliveryProperties properties;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        properties = new DeliveryProperties("test-internal-token", 200, 1L, 60L,
                new DeliveryProperties.Redis(""));
        orderMapper = mock(DeliveryOrderMapper.class);
        redisOps = new InMemoryStringRedisOps();
        mockMvc = mockMvc(new RiderLocationQueryService(orderMapper,
                new RiderLocationStore(redisOps, properties)));
    }

    @Test
    @DisplayName("3.2 本单买家配送中查询 → 200 + 经纬度/更新时间 + dropoff + distanceMeters（与重算一致）")
    void buyerSeesLocationInDeliveringOrder() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-RL-1"))
                .thenReturn(order("DELIVERING", 1001L));
        redisOps.set(RiderLocationStore.key(RIDER_ID), LOCATION_JSON, 60);

        MvcResult result = mockMvc.perform(get(PATH).header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-UT-RL-1"))
                .andExpect(jsonPath("$.data.lng").value(114.511))
                .andExpect(jsonPath("$.data.lat").value(38.042))
                .andExpect(jsonPath("$.data.updatedAt").value("2026-11-30T12:00:00Z"))
                .andExpect(jsonPath("$.data.dropoff.detail").value(ADDRESS_DETAIL))
                .andExpect(jsonPath("$.data.dropoff.lng").value(ADDRESS_LNG.doubleValue()))
                .andExpect(jsonPath("$.data.dropoff.lat").value(ADDRESS_LAT.doubleValue()))
                .andReturn();

        JsonNode data = body(result).path("data");
        // 前置存在性断言：缺字段或 nested 缺项时给出可读失败信息，而不是让下面的 decimalValue 静默取 0
        assertThat(data.has("lng") && data.has("lat")
                && data.path("dropoff").has("lng") && data.path("dropoff").has("lat")
                && data.has("distanceMeters"))
                .as("配送中响应必须同时带骑手经纬度、收货点经纬度与 distanceMeters，实际 data=%s", data)
                .isTrue();
        // 收货点数值逐字段校验（不依赖序列化后的字符串形态）
        assertThat(data.path("dropoff").path("lng").decimalValue()).isEqualByComparingTo(ADDRESS_LNG);
        assertThat(data.path("dropoff").path("lat").decimalValue()).isEqualByComparingTo(ADDRESS_LAT);

        // 期望值独立算出：用「响应里的」两点经纬度重算 Haversine，再按 Math.round 取整到米
        double recomputed = GeoDistance.meters(
                data.path("dropoff").path("lng").decimalValue(),
                data.path("dropoff").path("lat").decimalValue(),
                data.path("lng").decimalValue(),
                data.path("lat").decimalValue());
        long distanceMeters = data.path("distanceMeters").asLong();
        assertThat(distanceMeters).isPositive();
        // 取整口径：恰好等于 Math.round(重算值)
        assertThat(distanceMeters).isEqualTo(Math.round(recomputed));
        // spec「相差不超过 1 米」：响应里的经纬度是序列化后的十进制字面量，重新解析成 double 时可能
        // 落在原 double 的相邻可表示值上，在 .5 米边界处会让取整差 1 米；故显式留 ±1 米容差。
        assertThat((double) distanceMeters).isCloseTo(recomputed, within(1.0d));
    }

    @Test
    @DisplayName("3.2 非本单买家 → 403 + 2002，响应体不含经纬度/dropoff/distanceMeters 字段")
    void otherBuyerIsForbidden() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-RL-1"))
                .thenReturn(order("DELIVERING", 1001L));
        redisOps.set(RiderLocationStore.key(RIDER_ID), LOCATION_JSON, 60);

        MvcResult result = mockMvc.perform(get(PATH).header("X-User-Id", "2002"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))))
                .andExpect(content().string(not(containsString(ADDRESS_DETAIL))))
                .andReturn();

        // 裁决口径：dropoff / distanceMeters 两个 key 在 JSON 里不存在（不是断言为 null）；
        // 顺带把经纬度 key 也钉死，越权分支不组装任何位置字段。
        assertNoFieldNames(body(result), "lng", "lat", "dropoff", "distanceMeters");
    }

    @Test
    @DisplayName("3.2 送达后 → 422 + 3007，reason=LOCATION_NOT_VISIBLE，位置/收货点/距离字段全不存在")
    void deliveredOrderHidesLocation() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-RL-1"))
                .thenReturn(order("DELIVERED", 1001L));
        redisOps.set(RiderLocationStore.key(RIDER_ID), LOCATION_JSON, 60);

        MvcResult result = mockMvc.perform(get(PATH).header("X-User-Id", "1001"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("LOCATION_NOT_VISIBLE"))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))))
                .andExpect(content().string(not(containsString(ADDRESS_DETAIL))))
                .andReturn();

        // 裁决口径：lng / lat / dropoff / distanceMeters 四个 key 都不存在（不是断言为 null）
        assertNoFieldNames(body(result), "lng", "lat", "dropoff", "distanceMeters");
    }

    @Test
    @DisplayName("3.2 取消后 → 422 + 3007，位置/收货点/距离字段与送达同口径全不存在")
    void cancelledOrderHidesLocation() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-RL-1"))
                .thenReturn(order("CANCELLED", 1001L));
        redisOps.set(RiderLocationStore.key(RIDER_ID), LOCATION_JSON, 60);

        MvcResult result = mockMvc.perform(get(PATH).header("X-User-Id", "1001"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("LOCATION_NOT_VISIBLE"))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))))
                .andExpect(content().string(not(containsString(ADDRESS_DETAIL))))
                .andReturn();

        // 与送达同口径：lng / lat / dropoff / distanceMeters 四个 key 都不存在（不是断言为 null）
        assertNoFieldNames(body(result), "lng", "lat", "dropoff", "distanceMeters");
    }

    @Test
    @DisplayName("5.4 Redis 读取抛异常 → 200 + 「位置暂不可用」，data=null，不返回 500")
    void redisUnavailableDegradesToMessage() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-RL-1"))
                .thenReturn(order("DELIVERING", 1001L));
        MockMvc degraded = mockMvc(new RiderLocationQueryService(orderMapper,
                new RiderLocationStore(new FailingStringRedisOps(), properties)));

        degraded.perform(get(PATH).header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.message").value(OrderRiderLocationController.LOCATION_UNAVAILABLE_MESSAGE))
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    private MockMvc mockMvc(RiderLocationQueryService queryService) {
        return MockMvcBuilders
                .standaloneSetup(new OrderRiderLocationController(queryService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 回读响应体（UTF-8）为 JSON 树：字段「不存在」只能靠树判定，{@code doesNotExist} 对 null 也放行。 */
    private static JsonNode body(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 递归断言整棵 JSON 树里不存在给定字段名（含嵌套对象与数组元素），命中即失败并打印所在对象。 */
    private static void assertNoFieldNames(JsonNode node, String... forbiddenNames) {
        if (node.isObject()) {
            node.fields().forEachRemaining(entry -> {
                for (String forbidden : forbiddenNames) {
                    assertThat(entry.getKey())
                            .as("响应体 JSON 不应包含字段「%s」，实际对象=%s", forbidden, node)
                            .isNotEqualTo(forbidden);
                }
                assertNoFieldNames(entry.getValue(), forbiddenNames);
            });
        } else if (node.isArray()) {
            for (JsonNode child : node) {
                assertNoFieldNames(child, forbiddenNames);
            }
        }
    }

    /** 测试用订单：买家 1001、骑手演示编号、指定状态、收货点（详情 + 坐标，区别于骑手快照坐标）。 */
    private static DeliveryOrderEntity order(String status, long consumerId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId("D-UT-RL-1");
        order.setConsumerId(consumerId);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(9001L);
        order.setStatus(status);
        order.setVehicleRequired("E_BIKE");
        order.setAddressDetail(ADDRESS_DETAIL);
        order.setAddressLng(ADDRESS_LNG);
        order.setAddressLat(ADDRESS_LAT);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }

    /** 任务 5.4 的注入异常 fake：任何 Redis 操作都抛，用来证明读取路径降级而不是 500。 */
    private static final class FailingStringRedisOps implements StringRedisOps {

        @Override
        public Long incr(String key) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public String get(String key) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public String getDel(String key) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            throw new IllegalStateException("fake redis down");
        }

        @Override
        public void set(String key, String value, long ttlSeconds) {
            throw new IllegalStateException("fake redis down");
        }
    }
}