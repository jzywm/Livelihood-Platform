package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.idgen.IdGenerator;
import com.msz.delivery.application.location.RiderLocationStore;
import com.msz.delivery.application.order.RiderOrderStatusService;
import com.msz.delivery.application.order.RiderOrderStatusWriter;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;

/**
 * 任务 7.1 / 7.2 / 7.3 的<b>接入层</b>验收（无真库、无真 Redis：Mapper 与事务写入口用 Mockito 替身，
 * 实时位置用进程内 {@link InMemoryStringRedisOps}；真库路径见 {@code RiderOrderStatusMysqlTest}）。
 *
 * <p>覆盖：</p>
 * <ol>
 *   <li>{@code pickupInsideGeofenceSucceeds} —— 围栏内 {@code PICKUP}：{@code 200}，状态仍
 *       {@code DELIVERING}，写一条 {@code RIDER_PICKUP}；</li>
 *   <li>{@code deliveredInsideGeofenceSucceeds} —— 围栏内 {@code DELIVERED}：{@code 200}，
 *       状态 {@code DELIVERED}，写一条 {@code RIDER_DELIVER}；</li>
 *   <li>{@code geofenceOutsideRejectedWithoutWrites} —— 围栏外：{@code 422 + 3007} +
 *       {@code GEOFENCE_FAILED}，不写状态/事件；</li>
 *   <li>{@code nonRiderIsForbidden} —— 非本单骑手：{@code 403 + 2002}，不写状态/事件；</li>
 *   <li>{@code illegalActionRejected} —— 非法动作：{@code 422 + 3007} +
 *       {@code STATUS_NOT_ALLOWED}；</li>
 *   <li>{@code nonDeliveringOrderRejected} —— 非 {@code DELIVERING}：同码同 reason；</li>
 *   <li>{@code deliveredClearsCurrentOrderId} —— 7.2：送达后 Redis {@code current_order_id} 被清空；</li>
 *   <li>{@code missingUserIdIsUnauthorized} / {@code missingActionIsBadRequest} —— 401+2001 / 400+1001；</li>
 *   <li>{@code missingPositionFailsClosed} / {@code unknownOrderIsNotFound} —— 位置不可读按围栏失败、
 *       订单不存在 404+3006。</li>
 * </ol>
 */
class RiderOrderStatusControllerTest {

    private static final String RIDER_ID = "r_20260901001";

    private static final long RIDER_ACCOUNT_ID = 9001L;

    private static final String PICKUP_LNG = "116.397128";
    private static final String PICKUP_LAT = "39.916527";
    private static final String ADDRESS_LNG = "116.407526";
    private static final String ADDRESS_LAT = "39.904030";

    private DeliveryOrderMapper orderMapper;
    private RiderOrderStatusWriter writer;
    private IdGenerator idGenerator;
    private RiderLocationStore store;
    private InMemoryStringRedisOps redisOps;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        DeliveryProperties properties = new DeliveryProperties(
                "test-internal-token", 200, 1L, 60L, new DeliveryProperties.Redis(""));
        orderMapper = mock(DeliveryOrderMapper.class);
        writer = mock(RiderOrderStatusWriter.class);
        idGenerator = mock(IdGenerator.class);
        when(idGenerator.nextId(anyString())).thenReturn(7001L);
        redisOps = new InMemoryStringRedisOps();
        store = new RiderLocationStore(redisOps, properties);
        RiderOrderStatusService service =
                new RiderOrderStatusService(orderMapper, store, writer, idGenerator, properties);

        LocalValidatorFactoryBean validator = new LocalValidatorFactoryBean();
        validator.afterPropertiesSet();

        mockMvc = MockMvcBuilders
                .standaloneSetup(new RiderOrderStatusController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setValidator(validator)
                .build();
    }

    @Test
    @DisplayName("7.1 围栏内 PICKUP → 200，状态仍 DELIVERING，事件 RIDER_PICKUP（无状态更新）")
    void pickupInsideGeofenceSucceeds() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-1", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-1")).thenReturn(order);
        reportPosition(order, PICKUP_LNG, PICKUP_LAT);

        mockMvc.perform(post(path("D-UT-ST-1"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-UT-ST-1"))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        ArgumentCaptor<DeliveryOrderEventEntity> event =
                ArgumentCaptor.forClass(DeliveryOrderEventEntity.class);
        verify(writer, times(1)).recordPickup(event.capture());
        verify(writer, never()).markDelivered(any(), any(), any(), any());
        assertThat(event.getValue().getAction()).isEqualTo("RIDER_PICKUP");
        assertThat(event.getValue().getFromStatus()).isEqualTo("DELIVERING");
        assertThat(event.getValue().getToStatus()).isEqualTo("DELIVERING");
        assertThat(event.getValue().getOperatorType()).isEqualTo("RIDER");
        assertThat(event.getValue().getOperatorId()).isEqualTo("9001");
        assertThat(event.getValue().getReason()).contains("取货");
        assertThat(event.getValue().getOrderId()).isEqualTo("D-UT-ST-1");
    }

    @Test
    @DisplayName("7.1 围栏内 DELIVERED → 200，状态 DELIVERED，事件 RIDER_DELIVER（DELIVERING→DELIVERED）")
    void deliveredInsideGeofenceSucceeds() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-2", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-2")).thenReturn(order);
        reportPosition(order, ADDRESS_LNG, ADDRESS_LAT);

        mockMvc.perform(post(path("D-UT-ST-2"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"DELIVERED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.status").value("DELIVERED"));

        ArgumentCaptor<DeliveryOrderEventEntity> event =
                ArgumentCaptor.forClass(DeliveryOrderEventEntity.class);
        verify(writer, times(1)).markDelivered(eq("D-UT-ST-2"), eq("DELIVERING"), eq("DELIVERED"),
                event.capture());
        assertThat(event.getValue().getAction()).isEqualTo("RIDER_DELIVER");
        assertThat(event.getValue().getFromStatus()).isEqualTo("DELIVERING");
        assertThat(event.getValue().getToStatus()).isEqualTo("DELIVERED");
        assertThat(event.getValue().getOperatorType()).isEqualTo("RIDER");
        verify(writer, never()).recordPickup(any());
    }

    @Test
    @DisplayName("7.1/7.2 送达后清空 Redis current_order_id（经纬度保留），买家闸门由 5.3 负责")
    void deliveredClearsCurrentOrderId() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-3", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-3")).thenReturn(order);
        reportPosition(order, ADDRESS_LNG, ADDRESS_LAT);
        assertThat(redisOps.get(RiderLocationStore.key(RIDER_ID)))
                .contains("\"current_order_id\":\"D-UT-ST-3\"");

        mockMvc.perform(post(path("D-UT-ST-3"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"DELIVERED\"}"))
                .andExpect(status().isOk());

        String stored = redisOps.get(RiderLocationStore.key(RIDER_ID));
        assertThat(stored).as("送达后 current_order_id 必须清空").doesNotContain("current_order_id");
        assertThat(stored).as("位置本身保留，由状态闸门切断可见性").contains(ADDRESS_LNG);
    }

    @Test
    @DisplayName("7.1 围栏外 DELIVERED → 422 + 3007 + GEOFENCE_FAILED，不写状态与事件")
    void geofenceOutsideRejectedWithoutWrites() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-4", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-4")).thenReturn(order);
        // 骑手停在取货点（距送达点约 1.6km），却上报送达
        reportPosition(order, PICKUP_LNG, PICKUP_LAT);

        mockMvc.perform(post(path("D-UT-ST-4"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"DELIVERED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("GEOFENCE_FAILED"));

        verifyNoInteractions(writer);
        assertThat(order.getStatus()).as("拒绝不得改变订单状态").isEqualTo("DELIVERING");
    }

    @Test
    @DisplayName("7.1 非本单骑手（头存在但账号不匹配）→ 403 + 2002，无任何写入")
    void nonRiderIsForbidden() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-5", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-5")).thenReturn(order);
        reportPosition(order, PICKUP_LNG, PICKUP_LAT);

        mockMvc.perform(post(path("D-UT-ST-5"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", "9999")
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002));

        verifyNoInteractions(writer);
        assertThat(order.getStatus()).isEqualTo("DELIVERING");
    }

    @Test
    @DisplayName("7.1 非法动作（ACCEPT）→ 422 + 3007 + STATUS_NOT_ALLOWED，无写入")
    void illegalActionRejected() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-6", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-6")).thenReturn(order);
        reportPosition(order, PICKUP_LNG, PICKUP_LAT);

        mockMvc.perform(post(path("D-UT-ST-6"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"ACCEPT\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("7.1 订单非 DELIVERING（已送达）→ 422 + 3007 + STATUS_NOT_ALLOWED，无写入")
    void nonDeliveringOrderRejected() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-7", "DELIVERED");
        when(orderMapper.selectByOrderId("D-UT-ST-7")).thenReturn(order);
        reportPosition(order, ADDRESS_LNG, ADDRESS_LAT);

        mockMvc.perform(post(path("D-UT-ST-7"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"DELIVERED\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("7.1 骑手最近位置不可读 → 422 + 3007 + GEOFENCE_FAILED（fail-closed），无写入")
    void missingPositionFailsClosed() throws Exception {
        DeliveryOrderEntity order = order("D-UT-ST-8", "DELIVERING");
        when(orderMapper.selectByOrderId("D-UT-ST-8")).thenReturn(order);

        mockMvc.perform(post(path("D-UT-ST-8"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("GEOFENCE_FAILED"));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("7.1 订单不存在 → 404 + 3006，不触写入口")
    void unknownOrderIsNotFound() throws Exception {
        mockMvc.perform(post(path("D-UT-ST-404"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("R19 缺 X-User-Id → 401 + 2001（fail-closed），不触用例")
    void missingUserIdIsUnauthorized() throws Exception {
        mockMvc.perform(post(path("D-UT-ST-9"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"PICKUP\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(orderMapper, writer);
    }

    @Test
    @DisplayName("7.1 缺 action → 400 + 1001（契约 400 段）")
    void missingActionIsBadRequest() throws Exception {
        mockMvc.perform(post(path("D-UT-ST-10"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-User-Id", Long.toString(RIDER_ACCOUNT_ID))
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(writer);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private static String path(String orderId) {
        return "/delivery/rider/orders/" + orderId + "/status";
    }

    /** 写入一份骑手实时位置（等价 5.1 心跳），供围栏读取。 */
    private void reportPosition(DeliveryOrderEntity order, String lng, String lat) {
        store.save(order, new BigDecimal(lng), new BigDecimal(lat), "2026-12-01T00:00:00.000Z");
    }

    private static DeliveryOrderEntity order(String orderId, String status) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setConsumerId(1001L);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(RIDER_ACCOUNT_ID);
        order.setStatus(status);
        order.setMerchantPickupLng(new BigDecimal(PICKUP_LNG));
        order.setMerchantPickupLat(new BigDecimal(PICKUP_LAT));
        order.setAddressLng(new BigDecimal(ADDRESS_LNG));
        order.setAddressLat(new BigDecimal(ADDRESS_LAT));
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }
}