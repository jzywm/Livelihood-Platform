package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.delivery.application.location.RiderLocationService;
import com.msz.delivery.application.location.RiderLocationStore;
import com.msz.delivery.application.track.TrackChainWriter;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 5.1 的<b>接入层</b>验收（无真库、无真 Redis：Mapper 与轨迹写入口用 Mockito 替身，
 * 实时位置用进程内 {@link InMemoryStringRedisOps}）。
 *
 * <p>覆盖 spec「骑手位置心跳」四个 Scenario：</p>
 * <ol>
 *   <li>{@code heartbeatRefreshesRealtimeLocation} —— 本单骑手在配送中上报 → {@code 200}，
 *       Redis {@code rider:loc:r_20260901001} 被刷新为本次经纬度与当前订单号，轨迹写入口被调用一次；</li>
 *   <li>{@code nonRiderHeartbeatIsForbidden} —— 另一账号上报 → {@code 403 + 2002}，
 *       实时位置不变（键不存在）、不追加轨迹；</li>
 *   <li>{@code nonDeliveringOrderRejectsHeartbeat} —— 订单已送达 → {@code 422 + 3007} 且
 *       {@code data.reason=STATUS_NOT_ALLOWED}，不追加轨迹；</li>
 *   <li>{@code duplicateHeartbeatWithinWindowIsRateLimited} —— 1 秒窗口内第二次 → {@code 429 + 2004}，
 *       轨迹点数不变（写入口只被调一次）。</li>
 * </ol>
 */
class RiderLocationControllerTest {

    private static final String PATH = "/delivery/rider/location";

    private static final String RIDER_ID = "r_20260901001";

    private DeliveryOrderMapper orderMapper;
    private TrackChainWriter trackChainWriter;
    private InMemoryStringRedisOps redisOps;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        DeliveryProperties properties = new DeliveryProperties(
                "test-internal-token", 200, 1L, 60L, new DeliveryProperties.Redis(""));
        orderMapper = mock(DeliveryOrderMapper.class);
        trackChainWriter = mock(TrackChainWriter.class);
        redisOps = new InMemoryStringRedisOps();
        RiderLocationStore store = new RiderLocationStore(redisOps, properties);
        RiderLocationService service =
                new RiderLocationService(orderMapper, redisOps, properties, store, trackChainWriter);
        mockMvc = MockMvcBuilders
                .standaloneSetup(new RiderLocationController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("5.1 本单骑手配送中上报 → 200，实时位置刷新为本次经纬度，轨迹写入口被调用一次")
    void heartbeatRefreshesRealtimeLocation() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-1")).thenReturn(order("D-UT-1", "DELIVERING", 9001L));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9001")
                        .content(body("D-UT-1", "114.511", "38.042")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-UT-1"))
                .andExpect(jsonPath("$.data.acceptedAt").isNotEmpty());

        String stored = redisOps.get(RiderLocationStore.key(RIDER_ID));
        assertThat(stored).as("心跳必须刷新 rider:loc:{rider_id}").isNotNull();
        assertThat(stored).contains("114.511000").contains("38.042000")
                .contains("\"current_order_id\":\"D-UT-1\"")
                .contains("\"online_status\":\"DELIVERING\"");
        verify(trackChainWriter, times(1)).append(any(), any(), any(), any());
    }

    @Test
    @DisplayName("5.1 非本单骑手上报 → 403 + 2002，实时位置不变、不追加轨迹")
    void nonRiderHeartbeatIsForbidden() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-2")).thenReturn(order("D-UT-2", "DELIVERING", 9001L));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9999")
                        .content(body("D-UT-2", "114.511", "38.042")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002));

        assertThat(redisOps.get(RiderLocationStore.key(RIDER_ID)))
                .as("越权拒绝不得刷新实时位置").isNull();
        verifyNoInteractions(trackChainWriter);
    }

    @Test
    @DisplayName("5.1 订单非 DELIVERING（已送达）→ 422 + 3007，reason=STATUS_NOT_ALLOWED，不追加轨迹")
    void nonDeliveringOrderRejectsHeartbeat() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-3")).thenReturn(order("D-UT-3", "DELIVERED", 9001L));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9001")
                        .content(body("D-UT-3", "114.511", "38.042")))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        assertThat(redisOps.get(RiderLocationStore.key(RIDER_ID))).isNull();
        verifyNoInteractions(trackChainWriter);
    }

    @Test
    @DisplayName("5.1 去重窗口内重复心跳 → 429 + 2004，且只追加一次轨迹")
    void duplicateHeartbeatWithinWindowIsRateLimited() throws Exception {
        when(orderMapper.selectByOrderId("D-UT-4")).thenReturn(order("D-UT-4", "DELIVERING", 9001L));

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9001")
                        .content(body("D-UT-4", "114.511", "38.042")))
                .andExpect(status().isOk());

        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9001")
                        .content(body("D-UT-4", "114.512", "38.043")))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value(2004));

        verify(trackChainWriter, times(1)).append(any(), any(), any(), any());
    }

    @Test
    @DisplayName("5.1 缺 X-User-Id → 401 + 2001（fail-closed），不触用例")
    void missingUserIdIsUnauthorized() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body("D-UT-5", "114.511", "38.042")))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(orderMapper, trackChainWriter);
    }

    /** 测试用订单：本单骑手账号、演示 rider_id、UTC 创建时间。 */
    private static DeliveryOrderEntity order(String orderId, String status, long riderAccountId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setConsumerId(1001L);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(riderAccountId);
        order.setStatus(status);
        order.setVehicleRequired("E_BIKE");
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }

    private static String body(String orderId, String lng, String lat) {
        return "{\"orderId\":\"" + orderId + "\",\"lng\":" + lng + ",\"lat\":" + lat
                + ",\"at\":\"2026-11-30T12:00:00Z\"}";
    }
}