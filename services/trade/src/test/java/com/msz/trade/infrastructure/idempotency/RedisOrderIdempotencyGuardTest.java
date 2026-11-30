package com.msz.trade.infrastructure.idempotency;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import com.msz.trade.testsupport.FakeStringRedisOps;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.ThrowingStringRedisOps;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 下单幂等第 1 层（Redis 槽位）的单测（不连 Redis）。
 *
 * <p>覆盖三件事：① 同键只有第一次抢占成功（同键重放的 3008 由应用层翻译）；
 * ② 键形是 {@code trade:idem:{buyerId}:{idemKey}}（Ruling 3 的分区，避免不同买家同名键互撞）；
 * ③ Redis 不可用时 <b>fail-open</b>（返回成功 + WARN），下单不得 500。</p>
 */
@DisplayName("Ruling 3：Redis 幂等槽位（键分区 / TTL / fail-open）")
class RedisOrderIdempotencyGuardTest {

    private static final long TTL_SECONDS = 86_400L;

    @Test
    @DisplayName("同键第一次成功、第二次失败；不同买家的同名键互不影响；键形含 buyerId、TTL=24h")
    void claimIsPartitionedByBuyerAndOnlyWinsOnce() {
        FakeStringRedisOps redis = new FakeStringRedisOps();
        RedisOrderIdempotencyGuard guard = new RedisOrderIdempotencyGuard(redis, TTL_SECONDS);

        assertThat(guard.tryClaim(1001L, "k-1")).isTrue();
        assertThat(guard.tryClaim(1001L, "k-1")).as("同键重放必须抢占失败（应用层翻 3008）").isFalse();
        assertThat(guard.tryClaim(1002L, "k-1")).as("不同买家的同名键不得互相 409").isTrue();

        assertThat(redis.keys()).containsExactly("trade:idem:1001:k-1", "trade:idem:1002:k-1");
        assertThat(redis.ttlOf("trade:idem:1001:k-1")).isEqualTo(TTL_SECONDS);
        assertThat(RedisOrderIdempotencyGuard.keyOf(1001L, "k-1")).isEqualTo("trade:idem:1001:k-1");
    }

    @Test
    @DisplayName("release 释放槽位后同键可重试")
    void releaseAllowsRetry() {
        FakeStringRedisOps redis = new FakeStringRedisOps();
        RedisOrderIdempotencyGuard guard = new RedisOrderIdempotencyGuard(redis, TTL_SECONDS);

        assertThat(guard.tryClaim(1001L, "k-2")).isTrue();
        guard.release(1001L, "k-2");
        assertThat(redis.keys()).as("release 后槽位键被删除").isEmpty();
        assertThat(guard.tryClaim(1001L, "k-2")).as("释放后可重试").isTrue();
    }

    @Test
    @DisplayName("Redis 不可用 → fail-open：返回抢占成功并记 WARN，下单不因 Redis 故障 500")
    void redisDownFailsOpenWithWarning() {
        RedisOrderIdempotencyGuard guard = new RedisOrderIdempotencyGuard(new ThrowingStringRedisOps(), TTL_SECONDS);

        try (LogCapture logs = new LogCapture(RedisOrderIdempotencyGuard.class)) {
            assertThat(guard.tryClaim(1001L, "k-3")).as("Redis 故障时视为抢占成功（交给 uk_idem）").isTrue();
            guard.release(1001L, "k-3");
            assertThat(logs.hasMessage(Level.WARN, "fail-open")).isTrue();
        }
    }
}