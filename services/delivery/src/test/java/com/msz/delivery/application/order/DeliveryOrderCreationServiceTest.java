package com.msz.delivery.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.dto.DeliveryItemRequest;
import com.msz.delivery.pojo.dto.DeliveryPointRequest;
import com.msz.delivery.pojo.dto.InternalOrderCreateRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.util.List;
import org.apache.ibatis.exceptions.PersistenceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * 任务 4.1 / 4.2 / 4.3 的<b>用例层</b>验收（无真库：Mapper 与事务写入是 Mockito 替身，
 * 幂等指纹是 {@link StringRedisOps} 替身）。
 *
 * <p>这些用例回答的是「编排是否正确」：坐标/必填在校验层就被挡下（不触库）、重放不写第二张、
 * 同键不同意图 409、Redis 故障降级后仍建单、唯一键并发冲突回查首单、事件字段逐项正确。
 * 「事务回滚后两张表都没有行」需要真实事务，由 {@code InternalOrderMysqlTest} 覆盖。</p>
 */
class DeliveryOrderCreationServiceTest {

    private DeliveryOrderMapper orderMapper;
    private DeliveryOrderCreationWriter writer;
    private StringRedisOps redisOps;
    private IdGenerator idGenerator;
    private DeliveryOrderCreationService service;

    @BeforeEach
    void setUp() {
        orderMapper = mock(DeliveryOrderMapper.class);
        writer = mock(DeliveryOrderCreationWriter.class);
        redisOps = mock(StringRedisOps.class);
        idGenerator = mock(IdGenerator.class);
        when(idGenerator.nextId()).thenReturn(7001L);
        when(idGenerator.nextId(anyString())).thenReturn(8001L);
        when(writer.write(any(), any())).thenReturn(1);
        when(redisOps.setNx(anyString(), anyString(), anyLong())).thenReturn(true);
        service = new DeliveryOrderCreationService(orderMapper, writer, redisOps, idGenerator);
    }

    // ── 4.3 坐标必填（绕过 Web 层也不落单） ─────────────────────────────────

    @Test
    @DisplayName("4.3 缺取货点经度（用例层）→ 1001，不落单")
    void rejectsMissingPickupLngAtServiceBoundary() {
        InternalOrderCreateRequest request = request(point("裕华区 XX 商铺", null, "38.04"),
                point("裕华区 XX 路 88 号", "114.511", "38.042"));

        assertThatThrownBy(() -> service.create(request, "idem-1"))
                .isInstanceOf(DeliveryBusinessException.class)
                .satisfies(e -> assertThat(((DeliveryBusinessException) e).code())
                        .isEqualTo(DeliveryErrorCode.PARAM_MISSING));

        verifyNoInteractions(orderMapper);
        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.3 缺收货点纬度（用例层）→ 1001，不落单")
    void rejectsMissingAddressLatAtServiceBoundary() {
        InternalOrderCreateRequest request = request(point("裕华区 XX 商铺", "114.51", "38.04"),
                point("裕华区 XX 路 88 号", "114.511", null));

        assertThatThrownBy(() -> service.create(request, "idem-1"))
                .isInstanceOf(DeliveryBusinessException.class)
                .satisfies(e -> assertThat(((DeliveryBusinessException) e).code())
                        .isEqualTo(DeliveryErrorCode.PARAM_MISSING));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.3 经度越界（181）→ 1001，不落单")
    void rejectsOutOfRangeLngAtServiceBoundary() {
        InternalOrderCreateRequest request = request(point("裕华区 XX 商铺", "114.51", "38.04"),
                point("裕华区 XX 路 88 号", "181", "38.042"));

        assertThatThrownBy(() -> service.create(request, "idem-1"))
                .isInstanceOf(DeliveryBusinessException.class)
                .satisfies(e -> assertThat(((DeliveryBusinessException) e).code())
                        .isEqualTo(DeliveryErrorCode.PARAM_MISSING));

        verifyNoInteractions(writer);
    }

    @Test
    @DisplayName("4.1 缺 Idempotency-Key（用例层）→ 1001，不落单")
    void rejectsMissingIdempotencyKeyAtServiceBoundary() {
        assertThatThrownBy(() -> service.create(request(validPickup(), validAddress()), "  "))
                .isInstanceOf(DeliveryBusinessException.class)
                .satisfies(e -> assertThat(((DeliveryBusinessException) e).code())
                        .isEqualTo(DeliveryErrorCode.PARAM_MISSING));

        verifyNoInteractions(writer);
    }

    // ── 4.1 重放：返回首次结果，不产生第二张单 ──────────────────────────────

    @Test
    @DisplayName("4.1 同一 tradeOrderId 重放 → 返回首次单，writer 零调用、幂等指纹也不必再写")
    void replayReturnsFirstOrderAndSkipsWrites() {
        DeliveryOrderEntity first = order("D-FIRST", "O-2026090801");
        when(orderMapper.selectByTradeOrderId("O-2026090801")).thenReturn(first);

        DeliveryOrderEntity created = service.create(request(validPickup(), validAddress()), "idem-replay");

        assertThat(created.getOrderId()).isEqualTo("D-FIRST");
        assertThat(created.getStatus()).isEqualTo("DELIVERING");
        verify(writer, never()).write(any(), any());
        verifyNoInteractions(redisOps);
    }

    // ── 4.1 同键不同意图：409 + 3008 ────────────────────────────────────────

    @Test
    @DisplayName("4.1 同一 Idempotency-Key 绑定另一 tradeOrderId → 3008，不落单")
    void rejectsSameKeyDifferentTradeOrderId() {
        when(redisOps.setNx("delivery:idem:idem-x", "O-2026090801", 86_400L)).thenReturn(false);
        when(redisOps.get("delivery:idem:idem-x")).thenReturn("O-ANOTHER");

        assertThatThrownBy(() -> service.create(request(validPickup(), validAddress()), "idem-x"))
                .isInstanceOf(DeliveryBusinessException.class)
                .satisfies(e -> assertThat(((DeliveryBusinessException) e).code())
                        .isEqualTo(DeliveryErrorCode.IDEMPOTENCY_CONFLICT));

        verify(writer, never()).write(any(), any());
    }

    @Test
    @DisplayName("4.1 Redis 抛异常 → 跳过 3008 守卫继续建单（正确性由 uk_trade_order 保证）")
    void degradesGracefullyWhenRedisIsUnavailable() {
        when(redisOps.setNx(anyString(), anyString(), anyLong()))
                .thenThrow(new IllegalStateException("redis down"));

        DeliveryOrderEntity created = service.create(request(validPickup(), validAddress()), "idem-degraded");

        assertThat(created.getOrderId()).isEqualTo("D-7001");
        assertThat(created.getStatus()).isEqualTo("DELIVERING");
        verify(writer).write(any(), any());
    }

    // ── 4.1 唯一键并发冲突：回查首单 ────────────────────────────────────────

    @Test
    @DisplayName("4.1 写入命中 uk_trade_order（并发）→ 回查首单返回，不冒 500、不冒 409")
    void fallsBackToFirstOrderOnUniqueKeyConflict() {
        DeliveryOrderEntity first = order("D-RACE-WINNER", "O-2026090801");
        when(orderMapper.selectByTradeOrderId("O-2026090801")).thenReturn(null, first);
        when(writer.write(any(), any()))
                .thenThrow(new PersistenceException(new SQLException(
                        "Duplicate entry 'O-2026090801' for key 'uk_trade_order'", "23000", 1062)));

        DeliveryOrderEntity created = service.create(request(validPickup(), validAddress()), "idem-race");

        assertThat(created.getOrderId()).isEqualTo("D-RACE-WINNER");
        verify(writer).write(any(), any());
    }

    @Test
    @DisplayName("4.1 非唯一键冲突的落库异常原样上抛（不被误判成重放）")
    void rethrowsUnrelatedPersistenceFailure() {
        when(writer.write(any(), any()))
                .thenThrow(new PersistenceException(new SQLException("table is full", "HY000", 1114)));

        assertThatThrownBy(() -> service.create(request(validPickup(), validAddress()), "idem-err"))
                .isInstanceOf(PersistenceException.class);
    }

    // ── 4.2 成功建单：行与事件字段 ──────────────────────────────────────────

    @Test
    @DisplayName("4.2 首次建单 → 订单 DELIVERING + 一条 STATUS_CHANGE（SYSTEM）事件同批交给事务写入")
    void createsDeliveringOrderWithSystemStatusChangeEvent() {
        when(orderMapper.selectByTradeOrderId("O-2026090801")).thenReturn(null);

        DeliveryOrderEntity created = service.create(request(validPickup(), validAddress()), "idem-create");

        ArgumentCaptor<DeliveryOrderEntity> orderCaptor = ArgumentCaptor.forClass(DeliveryOrderEntity.class);
        ArgumentCaptor<DeliveryOrderEventEntity> eventCaptor =
                ArgumentCaptor.forClass(DeliveryOrderEventEntity.class);
        verify(writer).write(orderCaptor.capture(), eventCaptor.capture());
        verify(redisOps).setNx(eq("delivery:idem:idem-create"), eq("O-2026090801"), eq(86_400L));

        DeliveryOrderEntity order = orderCaptor.getValue();
        assertThat(order.getOrderId()).isEqualTo("D-7001");
        assertThat(order.getStatus()).isEqualTo("DELIVERING");
        assertThat(order.getRiderId()).isEqualTo(DeliveryOrderCreationService.DEMO_RIDER_ID);
        assertThat(order.getRiderAccountId()).isEqualTo(20001L);
        assertThat(order.getItems()).isEqualTo("[{\"itemId\":\"item_1\",\"qty\":2}]");
        assertThat(order.getTotalAmount()).isNull();
        assertThat(order.getDeliveryFee()).isNull();
        assertThat(order.getCreatedAt()).isNotNull();
        assertThat(created).isSameAs(order);

        DeliveryOrderEventEntity event = eventCaptor.getValue();
        assertThat(event.getOrderId()).isEqualTo(order.getOrderId());
        assertThat(event.getAction()).isEqualTo("STATUS_CHANGE");
        assertThat(event.getFromStatus()).isNull();
        assertThat(event.getToStatus()).isEqualTo("DELIVERING");
        assertThat(event.getOperatorType()).isEqualTo("SYSTEM");
        assertThat(event.getReason()).isEqualTo("演示口径：跳过支付/接单/备货，见 P-34");
        assertThat(event.getOccurredAt()).isEqualTo(order.getCreatedAt());
        assertThat(event.getEventId()).isEqualTo(8001L);
    }

    // ── 工具 ─────────────────────────────────────────────────────────────────

    private static InternalOrderCreateRequest request(DeliveryPointRequest pickup, DeliveryPointRequest address) {
        return new InternalOrderCreateRequest("O-2026090801", 10001L, "m_20260825001", 20001L,
                pickup, address, List.of(new DeliveryItemRequest("item_1", 2)));
    }

    private static DeliveryPointRequest validPickup() {
        return point("裕华区 XX 商铺", "114.51", "38.04");
    }

    private static DeliveryPointRequest validAddress() {
        return point("裕华区 XX 路 88 号", "114.511", "38.042");
    }

    private static DeliveryPointRequest point(String detail, String lng, String lat) {
        return new DeliveryPointRequest(detail,
                lng == null ? null : new BigDecimal(lng),
                lat == null ? null : new BigDecimal(lat));
    }

    private static DeliveryOrderEntity order(String orderId, String tradeOrderId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setTradeOrderId(tradeOrderId);
        order.setStatus("DELIVERING");
        return order;
    }
}