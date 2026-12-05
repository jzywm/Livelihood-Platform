package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.evidence.HashChainService;
import com.msz.delivery.application.track.TrackQueryService;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.1 / 6.2 / 6.3 的<b>接入层</b>验收（无真库：Mapper 用 Mockito，游标语义由桩按「键集分页」返回）。
 *
 * <p>覆盖 spec「轨迹查询与分段」三个 Scenario 与任务 6.3 的显式忽略：</p>
 * <ol>
 *   <li>{@code threePointsSplitIntoTwoPagesByCursor} —— 3 点 + {@code limit=2}：首段 2 点、
 *       {@code hasMore=true}，用 {@code nextCursor} 取到第 3 点且 {@code hasMore=false}；</li>
 *   <li>{@code emptyTrackReturnsOkWithEmptyPoints} —— 无轨迹 {@code 200} + {@code points=[]}；</li>
 *   <li>{@code otherBuyerIsForbiddenWithoutAnyTrackField} —— 非本单买家 {@code 403 + 2002}，
 *       响应体不含 {@code points}/{@code hash}/{@code chainTail}，且不读轨迹表；</li>
 *   <li>{@code missingIdentityIsUnauthorized} —— 缺 {@code X-User-Id} → {@code 401 + 2001}（R19），
 *       且不读任何表；</li>
 *   <li>{@code clientMonthParameterIsIgnored} —— 传错误月份/时间参数仍返回正确轨迹。</li>
 * </ol>
 */
class OrderTrackControllerTest {

    private static final String ORDER_ID = "D-UT-TRK-1";

    private static final String PATH = "/delivery/orders/" + ORDER_ID + "/track";

    private static final long BUYER = 1001L;

    /** 订单月：{@code delivery_order.created_at} 的 {@code YYYYMM}（锚点定位键）。 */
    private static final String ORDER_MONTH = "202611";

    /** 服务端时间基准（UTC），三点各相隔 10 秒。 */
    private static final LocalDateTime AT_1 = LocalDateTime.of(2026, 11, 30, 12, 0, 0);

    private static final LocalDateTime AT_2 = LocalDateTime.of(2026, 11, 30, 12, 0, 10);

    private static final LocalDateTime AT_3 = LocalDateTime.of(2026, 11, 30, 12, 0, 20);

    private DeliveryOrderMapper orderMapper;

    private DeliveryTrackMapper trackMapper;

    private DeliveryTrackAnchorMapper anchorMapper;

    private HashChainService hashChainService;

    private MockMvc mockMvc;

    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void setUp() {
        orderMapper = mock(DeliveryOrderMapper.class);
        trackMapper = mock(DeliveryTrackMapper.class);
        anchorMapper = mock(DeliveryTrackAnchorMapper.class);
        hashChainService = new HashChainService();
        mockMvc = MockMvcBuilders
                .standaloneSetup(new OrderTrackController(new TrackQueryService(
                        orderMapper, trackMapper, anchorMapper, hashChainService)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("6.1 3 点 + limit=2：首段 2 点 hasMore=true，nextCursor 取到第 3 点 hasMore=false")
    void threePointsSplitIntoTwoPagesByCursor() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));
        when(anchorMapper.selectByOrderIdAndMonth(ORDER_ID, ORDER_MONTH)).thenReturn(anchor("hash-3"));
        List<DeliveryTrackEntity> all = List.of(
                point(11L, AT_1, "114.511", "38.042", "hash-1"),
                point(12L, AT_2, "114.512", "38.043", "hash-2"),
                point(13L, AT_3, "114.513", "38.044", "hash-3"));
        when(trackMapper.selectFirstPage(ORDER_ID, 3)).thenReturn(all);

        MvcResult firstPage = mockMvc.perform(get(PATH).param("limit", "2").header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value(ORDER_ID))
                .andExpect(jsonPath("$.data.points.length()").value(2))
                .andExpect(jsonPath("$.data.points[0].at").value("2026-11-30T12:00:00Z"))
                .andExpect(jsonPath("$.data.points[0].lng").value(114.511))
                .andExpect(jsonPath("$.data.points[0].lat").value(38.042))
                .andExpect(jsonPath("$.data.points[0].hash").value("hash-1"))
                .andExpect(jsonPath("$.data.points[1].hash").value("hash-2"))
                .andExpect(jsonPath("$.data.hasMore").value(true))
                .andExpect(jsonPath("$.data.hash").value("hash-3"))
                .andExpect(jsonPath("$.data.chainTail").value("hash-3"))
                .andExpect(jsonPath("$.data.chainHead").value(hashChainService.genesisHash()))
                .andExpect(jsonPath("$.data.nextCursor").isNotEmpty())
                .andReturn();

        JsonNode firstBody = json.readTree(firstPage.getResponse().getContentAsString(StandardCharsets.UTF_8));
        String nextCursor = firstBody.path("data").path("nextCursor").asText();
        assertThat(nextCursor).as("hasMore=true 必须给出 nextCursor").isNotBlank();

        // 键集续页：游标就是第 2 点的 (at, track_id)，服务端只取严格在其后的点
        when(trackMapper.selectPageAfter(ORDER_ID, AT_2, 12L, 3)).thenReturn(List.of(all.get(2)));

        mockMvc.perform(get(PATH).param("limit", "2").param("cursor", nextCursor)
                        .header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.points.length()").value(1))
                .andExpect(jsonPath("$.data.points[0].hash").value("hash-3"))
                .andExpect(jsonPath("$.data.points[0].at").value("2026-11-30T12:00:20Z"))
                .andExpect(jsonPath("$.data.hasMore").value(false))
                .andExpect(jsonPath("$.data.nextCursor").doesNotExist());
    }

    @Test
    @DisplayName("6.1 无轨迹 → 200 + points=[] + hasMore=false（不是 404）")
    void emptyTrackReturnsOkWithEmptyPoints() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));
        when(anchorMapper.selectByOrderIdAndMonth(ORDER_ID, ORDER_MONTH)).thenReturn(null);
        when(trackMapper.selectFirstPage(ORDER_ID, TrackQueryService.DEFAULT_LIMIT + 1)).thenReturn(List.of());

        mockMvc.perform(get(PATH).header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value(ORDER_ID))
                .andExpect(jsonPath("$.data.points").isArray())
                .andExpect(jsonPath("$.data.points.length()").value(0))
                .andExpect(jsonPath("$.data.hasMore").value(false))
                .andExpect(jsonPath("$.data.nextCursor").doesNotExist());
    }

    @Test
    @DisplayName("6.2 非本单买家 → 403 + 2002，响应体不含任何轨迹点字段，且不读轨迹表")
    void otherBuyerIsForbiddenWithoutAnyTrackField() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));

        mockMvc.perform(get(PATH).header("X-User-Id", "2002"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002))
                .andExpect(content().string(not(containsString("points"))))
                .andExpect(content().string(not(containsString("chainTail"))))
                .andExpect(content().string(not(containsString("chainHead"))))
                .andExpect(content().string(not(containsString("hash"))))
                .andExpect(content().string(not(containsString("114.511"))));

        verifyNoInteractions(trackMapper, anchorMapper);
    }

    @Test
    @DisplayName("6.2/R19 缺 X-User-Id → 401 + 2001（未认证），且不读任何表")
    void missingIdentityIsUnauthorized() throws Exception {
        mockMvc.perform(get(PATH))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(content().string(not(containsString("points"))))
                .andExpect(content().string(not(containsString("chainTail"))));

        verifyNoInteractions(orderMapper, trackMapper, anchorMapper);
    }

    @Test
    @DisplayName("6.3 传错误月份/日期参数 → 仍按订单 created_at 定位并返回正确轨迹")
    void clientMonthParameterIsIgnored() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));
        when(anchorMapper.selectByOrderIdAndMonth(ORDER_ID, ORDER_MONTH)).thenReturn(anchor("hash-3"));
        when(trackMapper.selectFirstPage(ORDER_ID, TrackQueryService.DEFAULT_LIMIT + 1)).thenReturn(List.of(
                point(11L, AT_1, "114.511", "38.042", "hash-1"),
                point(12L, AT_2, "114.512", "38.043", "hash-2"),
                point(13L, AT_3, "114.513", "38.044", "hash-3")));

        mockMvc.perform(get(PATH)
                        .header("X-User-Id", "1001")
                        .param("month", "1999-01")
                        .param("date", "1999-01-15")
                        .param("from", "1999-01-01T00:00:00Z")
                        .param("to", "1999-01-31T23:59:59Z")
                        .param("orderCreatedAt", "1999-01-01T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.points.length()").value(3))
                .andExpect(jsonPath("$.data.points[0].at").value("2026-11-30T12:00:00Z"))
                .andExpect(jsonPath("$.data.points[2].at").value("2026-11-30T12:00:20Z"))
                .andExpect(jsonPath("$.data.hasMore").value(false));
    }

    @Test
    @DisplayName("6.1 limit 超上限截到 500（取 501 条判 hasMore），不报错")
    void limitOverMaximumIsClampedTo500() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));
        when(anchorMapper.selectByOrderIdAndMonth(ORDER_ID, ORDER_MONTH)).thenReturn(null);
        when(trackMapper.selectFirstPage(ORDER_ID, 501))
                .thenReturn(List.of(point(11L, AT_1, "114.511", "38.042", "hash-1")));

        mockMvc.perform(get(PATH).param("limit", "1000").header("X-User-Id", "1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.points.length()").value(1));

        verify(trackMapper).selectFirstPage(ORDER_ID, 501);
    }

    @Test
    @DisplayName("6.1 limit<=0 → 400 + 1001，不读轨迹表")
    void nonPositiveLimitIsRejected() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));

        mockMvc.perform(get(PATH).param("limit", "0").header("X-User-Id", "1001"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verify(trackMapper, never()).selectFirstPage(any(), anyInt());
    }

    @Test
    @DisplayName("6.1 非法游标 → 400 + 1001（默认回退首页会让翻页静默重复，不允许）")
    void invalidCursorIsRejected() throws Exception {
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order(BUYER));
        when(anchorMapper.selectByOrderIdAndMonth(ORDER_ID, ORDER_MONTH)).thenReturn(null);

        mockMvc.perform(get(PATH).param("cursor", "not-a-valid-cursor").header("X-User-Id", "1001"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verify(trackMapper, never()).selectFirstPage(any(), anyInt());
        verify(trackMapper, never()).selectPageAfter(any(), any(), org.mockito.ArgumentMatchers.anyLong(),
                anyInt());
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** 本单买家、订单创建时间固定在 2026-11-30（订单月 202611）。 */
    private static DeliveryOrderEntity order(long consumerId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(ORDER_ID);
        order.setConsumerId(consumerId);
        order.setStatus("DELIVERING");
        order.setCreatedAt(LocalDateTime.of(2026, 11, 30, 12, 0, 0));
        return order;
    }

    private static DeliveryTrackAnchorEntity anchor(String lastHash) {
        DeliveryTrackAnchorEntity anchor = new DeliveryTrackAnchorEntity();
        anchor.setOrderId(ORDER_ID);
        anchor.setMonth(ORDER_MONTH);
        anchor.setLastHash(lastHash);
        anchor.setUpdatedAt(AT_3);
        return anchor;
    }

    private static DeliveryTrackEntity point(long trackId, LocalDateTime at,
                                             String lng, String lat, String hash) {
        DeliveryTrackEntity track = new DeliveryTrackEntity();
        track.setTrackId(trackId);
        track.setOrderId(ORDER_ID);
        track.setAt(at);
        track.setLng(new BigDecimal(lng));
        track.setLat(new BigDecimal(lat));
        track.setHash(hash);
        return track;
    }
}