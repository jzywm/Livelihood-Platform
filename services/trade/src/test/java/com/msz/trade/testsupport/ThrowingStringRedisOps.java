package com.msz.trade.testsupport;

import com.msz.common.redis.StringRedisOps;
import java.util.List;

/**
 * 「Redis 不可用」替身：六个原语一律抛 {@link IllegalStateException}。
 *
 * <p>用于验证 Ruling 3 的 fail-open——下单幂等第 1 层必须记 WARN 并返回「抢占成功」，
 * 绝不能把 Redis 故障变成下单 500。</p>
 */
public final class ThrowingStringRedisOps implements StringRedisOps {

    @Override
    public Long incr(String key) {
        throw down();
    }

    @Override
    public Boolean expire(String key, long seconds) {
        throw down();
    }

    @Override
    public String get(String key) {
        throw down();
    }

    @Override
    public String getDel(String key) {
        throw down();
    }

    @Override
    public Boolean setNx(String key, String value, long ttlSeconds) {
        throw down();
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        throw down();
    }

    private static IllegalStateException down() {
        return new IllegalStateException("Redis 不可用（测试替身）");
    }
}