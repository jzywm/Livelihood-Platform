package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.order.DeliveryOrderCreationService;
import com.msz.delivery.application.order.DeliveryOrderCreationWriter;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 4.1 / 4.3 的<b>接入层</b>验收（无真库、无 Redis：Mapper 与事务写入用 Mockito 替身，
 * 幂等指纹用进程内 {@link InMemoryStringRedisOps}）。
 *
 * <p>覆盖 spec「内部建单与幂等」的四个 Scenario 与 4.3 的三条坐标校验：</p>
 * <ol>
 *   <li>内部 Token 缺失 / 错误 / 服务端未配置 → {@code 401 + 2001}（fail-closed），且不触用例；</li>
 *   <li>缺 {@code Idempotency-Key} → {@code 400 + 1001}，不落单；</li>
 *   <li>同一 {@code tradeOrderId} 重放 → 返回首次 {@code orderId}，不再写入（不产生第二张单）；</li>
 *   <li>同一 {@code Idempotency-Key} 换一个 {@code tradeOrderId} → {@code 409 + 3008}；</li>
 *   <li>缺取货点经度 / 缺收货点纬度 / 经纬度越界 → {@code 400 + 1001}，不落单。</li>
 * </ol>
 *
 * <p><b>「不落单」怎么证明</b>：这些分支必须 {@code writer.write} 零调用（唯一写库入口）——
 * 真库的「总数为 0/1」断言在 {@code InternalOrderMysqlTest} 里再钉一次。</p>
 */
class InternalOrderControllerTest {

    private static final String VALID_BODY = """
            {
              "tradeOrderId": "O-2026090801",
              "consumerId": 10001,
              "merchantId": "m_20260825001",
              "riderAccountId": 20001,
              "merchantPickup": {"detail": "裕华区 XX 商铺", "lng": 114.51, "lat": 38.04},
              "address": {"detail": "裕华区 XX 路 88 号", "lng": 114.511, "lat": 38.042},
              "items": [{"itemId": "item_20260901001", "qty": 1}]
            }
            """;

    private static final String VALID_PATH = "/delivery/internal/orders";

    private DeliveryOrderMapper orderMapper;
    private DeliveryOrderCreationWriter writer;
    private InMemoryStringRedisOps redisOps;
    private IdGenerator idGenerator;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        orderMapper = mock(DeliveryOrderMapper.class);
        writer = mock(DeliveryOrderCreationWriter.class);
        redisOps = new InMemoryStringRedisOps();
        idGenerator = mock(IdGenerator.class);
        when(idGenerator.nextId()).thenReturn(7001L);
        when(idGenerator.nextId(anyString())).thenReturn(8001L);
        when(writer.write(any(), any())).thenReturn(1);

        DeliveryOrderCreationService service =
                new DeliveryOrderCreationService(orderMapper, writer, redisOps, idGenerator);
        mockMvc = MockMvcBuilders
                .standaloneSetup(new InternalOrderController(service, properties("test-internal-token")))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    // ── 方法不匹配：405 + 3006，且不触达业务（R24）─────────────────────────

    @Test
    @DisplayName("GET /delivery/internal/orders（该路径只支持 POST）→ 405 + 3006，不落库、不触达业务、不碰 Redis")
    void getOnPostOnlyInternalPathReturns405And3006() throws Exception {
        // 用 Mockito 替身而不是 InMemoryStringRedisOps：这样能断言「一次 Redis 调用都没有」
        StringRedisOps redis = mock(StringRedisOps.class);
        DeliveryOrderCreationService service =
                new DeliveryOrderCreationService(orderMapper, writer, redis, idGenerator);
        MockMvc methodNotAllowed = MockMvcBuilders
                .standaloneSetup(new InternalOrderController(service, properties("test-internal-token")))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        ResultActions result = methodNotAllowed.perform(get(VALID_PATH))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.code").value(3006))
                .andExpect(jsonPath("$.message").value("对象不存在"))
                .andExpect(content().string(containsString("\"data\":null")))
                .andExpect(content().string(not(containsString("\"code\":5000"))))
                .andExpect(content().string(not(containsString("\"code\":1002"))))
                .andExpect(content().string(not(containsString("POST"))));

        assertThat(result.andReturn().getResponse().getHeader("Allow"))
                .as("响应体不回显方法列表，本类也不自行改写 Allow（实测这条路径上 Spring 不写该头）")
                .isNull();

        verifyNoInteractions(orderMapper, writer, redis);
    }

    // ── 4.1 鉴权：401 + 2001，fail-closed ───────────────────────────────────

    @Test
    @DisplayName("4.1 缺 X-Internal-Token → 401 + 2001，且不进入建单用例、不写库")
    void missingInternalTokenIsRejectedWith401() throws Exception {
        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-001")
                        .content(VALID_BODY))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(orderMapper);
        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.1 错误 X-Internal-Token → 401 + 2001，且不写库")
    void wrongInternalTokenIsRejectedWith401() throws Exception {
        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "wrong-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-002")
                        .content(VALID_BODY))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.1 服务端未配置内部 Token（期望值为空）→ 401 + 2001（fail-closed，不免鉴权放行）")
    void unconfiguredInternalTokenFailsClosed() throws Exception {
        DeliveryOrderCreationService service =
                new DeliveryOrderCreationService(orderMapper, writer, redisOps, idGenerator);
        MockMvc failClosed = MockMvcBuilders
                .standaloneSetup(new InternalOrderController(service, properties("")))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        failClosed.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-003")
                        .content(VALID_BODY))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(writer);
    }

    // ── 4.1 缺幂等键：400 + 1001，不落单 ────────────────────────────────────

    @Test
    @DisplayName("4.1 缺 Idempotency-Key → 400 + 1001，不落单")
    void missingIdempotencyKeyIsRejectedWith400() throws Exception {
        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .content(VALID_BODY))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(orderMapper);
        verifyNoInteractions(writer);
    }

    // ── 4.1 同一 tradeOrderId 重放：返回首单、不写第二张 ────────────────────

    @Test
    @DisplayName("4.1 同一 tradeOrderId 重放（换 Idempotency-Key 亦然）→ 200 返回首次 orderId，writer 零调用")
    void replayReturnsFirstOrderWithoutSecondInsert() throws Exception {
        DeliveryOrderEntity first = order("D-7001", "O-2026090801");
        when(orderMapper.selectByTradeOrderId("O-2026090801")).thenReturn(first);

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-other")
                        .content(VALID_BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-7001"))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        verify(writer, never()).write(any(), any());
    }

    // ── 4.1 同键不同意图：409 + 3008 ────────────────────────────────────────

    @Test
    @DisplayName("4.1 同一 Idempotency-Key 绑定另一 tradeOrderId → 409 + 3008，不落单")
    void sameKeyDifferentIntentIsRejectedWith409() throws Exception {
        redisOps.setNx("delivery:idem:idem-009", "O-OTHER-ORDER", 86_400L);

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-009")
                        .content(VALID_BODY))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value(3008));

        verify(writer, never()).write(any(), any());
    }

    // ── 4.3 坐标校验：400 + 1001，不落单 ────────────────────────────────────

    @Test
    @DisplayName("4.3 缺取货点经度 → 400 + 1001，不落单")
    void missingPickupLngIsRejectedWith400() throws Exception {
        String body = VALID_BODY.replace("\"lng\": 114.51,", "");

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-004")
                        .content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(orderMapper);
        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.3 缺收货点纬度 → 400 + 1001，不落单")
    void missingAddressLatIsRejectedWith400() throws Exception {
        String body = VALID_BODY.replace(", \"lat\": 38.042}", "}");

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-005")
                        .content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(orderMapper);
        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.3 经度越界（180.5）→ 400 + 1001，不落单")
    void outOfRangeLngIsRejectedWith400() throws Exception {
        String body = VALID_BODY.replace("\"lng\": 114.511", "\"lng\": 180.5");

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-006")
                        .content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.3 纬度越界（-90.5）→ 400 + 1001，不落单")
    void outOfRangeLatIsRejectedWith400() throws Exception {
        String body = VALID_BODY.replace("\"lat\": 38.04}", "\"lat\": -90.5}");

        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-007")
                        .content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(writer);
    }

    // ── 4.2 成功建单：DELIVERING + 一条 STATUS_CHANGE 系统事件 ──────────────

    @Test
    @DisplayName("4.2 首次建单 → 200、orderId=D-7001、status=DELIVERING；写入同一事务的订单与"
            + "一条 STATUS_CHANGE（operator_type=SYSTEM，reason 注明演示口径）")
    void firstCreateReturnsDeliveringOrderAndSystemEvent() throws Exception {
        mockMvc.perform(post(VALID_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .header(InternalOrderController.INTERNAL_TOKEN_HEADER, "test-internal-token")
                        .header(InternalOrderController.IDEMPOTENCY_KEY_HEADER, "idem-008")
                        .content(VALID_BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-7001"))
                .andExpect(jsonPath("$.data.status").value("DELIVERING"));

        ArgumentCaptor<DeliveryOrderEntity> orderCaptor = ArgumentCaptor.forClass(DeliveryOrderEntity.class);
        ArgumentCaptor<DeliveryOrderEventEntity> eventCaptor =
                ArgumentCaptor.forClass(DeliveryOrderEventEntity.class);
        verify(writer).write(orderCaptor.capture(), eventCaptor.capture());

        DeliveryOrderEntity order = orderCaptor.getValue();
        assertThat(order.getOrderId()).isEqualTo("D-7001");
        assertThat(order.getTradeOrderId()).isEqualTo("O-2026090801");
        assertThat(order.getStatus()).as("D4：建单即 DELIVERING").isEqualTo("DELIVERING");
        assertThat(order.getRiderId()).as("D3：rider_id 写固定演示值")
                .isEqualTo(DeliveryOrderCreationService.DEMO_RIDER_ID);
        assertThat(order.getRiderAccountId()).as("D3：rider_account_id 取请求值").isEqualTo(20001L);
        assertThat(order.getMerchantPickupLng()).isEqualByComparingTo("114.51");
        assertThat(order.getAddressLat()).isEqualByComparingTo("38.042");
        assertThat(order.getItems()).contains("item_20260901001").contains("qty");
        assertThat(order.getTotalAmount()).as("R4/R-01：金额不写入，由库默认 0.00 占位").isNull();

        DeliveryOrderEventEntity event = eventCaptor.getValue();
        assertThat(event.getOrderId()).isEqualTo("D-7001");
        assertThat(event.getAction()).isEqualTo("STATUS_CHANGE");
        assertThat(event.getOperatorType()).isEqualTo("SYSTEM");
        assertThat(event.getFromStatus()).isNull();
        assertThat(event.getToStatus()).isEqualTo("DELIVERING");
        assertThat(event.getReason()).isEqualTo("演示口径：跳过支付/接单/备货，见 P-34");
    }

    // ── 工具 ─────────────────────────────────────────────────────────────────

    private static DeliveryProperties properties(String internalToken) {
        return new DeliveryProperties(internalToken, null, null, null, null);
    }

    private static DeliveryOrderEntity order(String orderId, String tradeOrderId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setTradeOrderId(tradeOrderId);
        order.setStatus("DELIVERING");
        return order;
    }
}