package com.msz.delivery.application.location;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.1 的实时位置 TTL 验收（D10 / E-55）：心跳写 {@code rider:loc:{rider_id}} 必须用
 * {@code delivery.rider-loc-ttl-seconds}（默认 60）作为 {@code SET ... EX} 的过期秒数，
 * 不能写死、也不能退化成永不过期。
 *
 * <p>用记录 TTL 的 {@link RecordingRedisOps}（继承进程内实现、只旁路记录）驱动：
 * 配成 45 秒时写入的 TTL 必须是 45；配成默认值（缺省）时必须是 60。</p>
 */
class RiderLocationStoreTest {

    @Test
    @DisplayName("5.1 实时位置 TTL 取配置 rider-loc-ttl-seconds=45（不是写死 60）")
    void ttlComesFromConfiguration() {
        RecordingRedisOps ops = new RecordingRedisOps();
        DeliveryProperties properties = new DeliveryProperties(
                "", 200, 1L, 45L, new DeliveryProperties.Redis(""));
        RiderLocationStore store = new RiderLocationStore(ops, properties);

        store.save(order(), new BigDecimal("114.511"), new BigDecimal("38.042"),
                "2026-11-30T12:00:00Z");

        assertThat(ops.lastTtlSeconds).isEqualTo(45L);
        assertThat(ops.get(RiderLocationStore.key("r_20260901001")))
                .contains("114.511000").contains("38.042000");
    }

    @Test
    @DisplayName("5.1 未配置 TTL 时取缺省 60 秒（E-55 登记值）")
    void ttlFallsBackToDefault() {
        RecordingRedisOps ops = new RecordingRedisOps();
        DeliveryProperties properties = new DeliveryProperties(
                "", 200, 1L, null, new DeliveryProperties.Redis(""));
        RiderLocationStore store = new RiderLocationStore(ops, properties);

        store.save(order(), new BigDecimal("114.511"), new BigDecimal("38.042"),
                "2026-11-30T12:00:00Z");

        assertThat(ops.lastTtlSeconds).isEqualTo(60L);
    }

    private static DeliveryOrderEntity order() {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId("D-UT-TTL-1");
        order.setRiderId("r_20260901001");
        order.setVehicleRequired("E_BIKE");
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }

    /** 记录最近一次 {@code set} 的 TTL，其余操作委托进程内实现（仅测试用）。 */
    private static final class RecordingRedisOps implements StringRedisOps {

        private final InMemoryStringRedisOps delegate = new InMemoryStringRedisOps();

        private long lastTtlSeconds = -1L;

        @Override
        public Long incr(String key) {
            return delegate.incr(key);
        }

        @Override
        public Boolean expire(String key, long seconds) {
            return delegate.expire(key, seconds);
        }

        @Override
        public String get(String key) {
            return delegate.get(key);
        }

        @Override
        public String getDel(String key) {
            return delegate.getDel(key);
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            return delegate.setNx(key, value, ttlSeconds);
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            return delegate.eval(script, keys, args);
        }

        @Override
        public void set(String key, String value, long ttlSeconds) {
            this.lastTtlSeconds = ttlSeconds;
            delegate.set(key, value, ttlSeconds);
        }
    }
}