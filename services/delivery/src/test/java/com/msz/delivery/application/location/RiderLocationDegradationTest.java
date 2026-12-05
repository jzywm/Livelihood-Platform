package com.msz.delivery.application.location;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.track.TrackChainWriter;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.pojo.dto.RiderLocationRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.vo.RiderLocationAckView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.4 的心跳侧验收：<b>Redis 不可用时心跳照常受理、轨迹照常入链，仅去重降级为不去重</b>。
 *
 * <p>用注入异常的 fake {@link StringRedisOps}（{@link FailingStringRedisOps}）驱动：
 * {@code setNx} 与 {@code set} 都抛，心跳仍返回 {@code 200}（{@code RiderLocationAckView}），
 * 轨迹写入口被调用；连续两次上报两次都入链（窗口内不再限流）。</p>
 */
class RiderLocationDegradationTest {

    private DeliveryOrderMapper orderMapper;
    private TrackChainWriter trackChainWriter;
    private RiderLocationService service;

    @BeforeEach
    void setUp() {
        DeliveryProperties properties = new DeliveryProperties(
                "test-internal-token", 200, 1L, 60L, new DeliveryProperties.Redis(""));
        orderMapper = mock(DeliveryOrderMapper.class);
        trackChainWriter = mock(TrackChainWriter.class);
        RiderLocationStore store = new RiderLocationStore(new FailingStringRedisOps(), properties);
        service = new RiderLocationService(orderMapper, new FailingStringRedisOps(), properties,
                store, trackChainWriter);
        when(orderMapper.selectByOrderId("D-DG-1")).thenReturn(order("D-DG-1"));
    }

    @Test
    @DisplayName("5.4 Redis set/setNx 抛异常 → 心跳仍 200 受理，轨迹写入口被调用，不冒 500")
    void heartbeatStillAcceptedWhenRedisFails() {
        RiderLocationAckView ack = service.report(9001L,
                new RiderLocationRequest("D-DG-1", new BigDecimal("114.511"), new BigDecimal("38.042"),
                        "2026-11-30T12:00:00Z"));

        assertThat(ack.orderId()).isEqualTo("D-DG-1");
        assertThat(ack.acceptedAt()).isNotBlank();
        verify(trackChainWriter, times(1)).append(any(), any(), any(), any());
    }

    @Test
    @DisplayName("5.4 Redis 不可用时去重降级为不去重：连续两次心跳都入链（不再 429）")
    void dedupeDegradesToNoDedupe() {
        service.report(9001L, new RiderLocationRequest("D-DG-1",
                new BigDecimal("114.511"), new BigDecimal("38.042"), null));
        service.report(9001L, new RiderLocationRequest("D-DG-1",
                new BigDecimal("114.512"), new BigDecimal("38.043"), null));

        verify(trackChainWriter, times(2)).append(any(), any(), any(), any());
    }

    private static DeliveryOrderEntity order(String orderId) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setConsumerId(1001L);
        order.setRiderId("r_20260901001");
        order.setRiderAccountId(9001L);
        order.setStatus("DELIVERING");
        order.setVehicleRequired("E_BIKE");
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }

    /** 注入异常 fake：所有原语都抛，模拟 Redis 不可用。 */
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