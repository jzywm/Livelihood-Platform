package com.msz.trade.infrastructure.idempotency;

import com.msz.common.redis.StringRedisOps;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 下单幂等第 1 层（Redis 槽位）的生产实现（design D4 / Ruling 3）。
 *
 * <p><b>键形状</b>：{@code trade:idem:{buyerId}:{idemKey}}，SET NX + TTL（{@code trade.idempotency-ttl}，
 * 缺省 24h）。设计 D4 写的是 {@code trade:idem:{key}}，但 DB 唯一键是
 * {@code uk_idem(buyer_id, idem_key)}——不带 buyerId 会让<b>不同买家的同名键</b>互相 409。
 * 此偏离登记在报告 DEVIATION 中，由父 agent 回注 design。</p>
 *
 * <p><b>fail-open</b>（Ruling 3 原文）：Redis 不可用时不得让下单 500。连不上 / 超时 / 命令报错一律
 * 记 WARN 并返回 {@code true}（视为抢占成功），幂等由第 2 层 {@code uk_idem} 兜底；
 * 反过来商品读是 fail-closed，两者不混。</p>
 *
 * <p><b>为什么 {@code release} 也吞异常</b>：释放失败只会让该键在 TTL 内保持占用（表现为一次
 * 多余的 3008），比把原始业务异常替换成 Redis 异常安全。</p>
 */
public final class RedisOrderIdempotencyGuard implements OrderIdempotencyGuard {

    /** 幂等键前缀（Ruling 3；与 design D4 的 {@code trade:idem:} 同源，后接买家维度分区）。 */
    public static final String KEY_PREFIX = "trade:idem:";

    /** 占位值：本层只关心键是否存在，不存首次结果（3008 语义不需要回放）。 */
    private static final String CLAIMED = "1";

    private static final Logger log = LoggerFactory.getLogger(RedisOrderIdempotencyGuard.class);

    private final StringRedisOps redis;

    private final long ttlSeconds;

    /**
     * @param redis      Redis 原语（Boot 的 {@code StringRedisTemplate} 适配器）
     * @param ttlSeconds 槽位存活期（{@code trade.idempotency-ttl}，必须为正）
     */
    public RedisOrderIdempotencyGuard(StringRedisOps redis, long ttlSeconds) {
        this.redis = Objects.requireNonNull(redis, "redis");
        if (ttlSeconds <= 0) {
            throw new IllegalArgumentException("ttlSeconds must be positive: " + ttlSeconds);
        }
        this.ttlSeconds = ttlSeconds;
    }

    @Override
    public boolean tryClaim(long buyerId, String idemKey) {
        String key = keyOf(buyerId, idemKey);
        try {
            return Boolean.TRUE.equals(redis.setNx(key, CLAIMED, ttlSeconds));
        } catch (RuntimeException e) {
            // fail-open：只靠 DB uk_idem，绝不把 Redis 故障变成下单 500（Ruling 3）
            log.warn("下单幂等 Redis 不可用，降级为仅靠 uk_idem（fail-open）buyerId={} idemKey={} key={} cause={}",
                    buyerId, idemKey, key, e.toString());
            return true;
        }
    }

    @Override
    public void release(long buyerId, String idemKey) {
        String key = keyOf(buyerId, idemKey);
        try {
            redis.getDel(key);
        } catch (RuntimeException e) {
            log.warn("下单幂等槽位释放失败（键将按 TTL 自然过期）buyerId={} idemKey={} cause={}",
                    buyerId, idemKey, e.toString());
        }
    }

    /** Redis 键：{@code trade:idem:{buyerId}:{idemKey}}（Ruling 3 的分区口径）。 */
    public static String keyOf(long buyerId, String idemKey) {
        return KEY_PREFIX + buyerId + ":" + idemKey;
    }

    /** 槽位 TTL（秒），供装配/用例断言。 */
    public long ttlSeconds() {
        return ttlSeconds;
    }
}