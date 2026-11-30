package com.msz.trade.testsupport;

import com.msz.common.redis.StringRedisOps;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * {@link StringRedisOps} 的内存替身（不连 Redis），口径与 prod 的 {@code FakeStringRedisOps} 一致：
 * 实现 {@code incr/expire/get/getDel/setNx}，并记录每次 {@code setNx} 的键与 TTL。
 *
 * <p>{@code eval} 本组未使用，抛 {@link UnsupportedOperationException}（避免静默走空实现）。</p>
 */
public final class FakeStringRedisOps implements StringRedisOps {

    /** 一次 {@code setNx} 调用的快照（键 + TTL 秒）。 */
    public record SetNxCall(String key, String value, long ttlSeconds) {
    }

    private final Map<String, String> values = new LinkedHashMap<>();

    private final Map<String, Long> counters = new HashMap<>();

    private final Map<String, Long> ttls = new HashMap<>();

    private final List<SetNxCall> setNxCalls = new ArrayList<>();

    @Override
    public synchronized Long incr(String key) {
        return counters.merge(key, 1L, Long::sum);
    }

    @Override
    public synchronized Boolean expire(String key, long seconds) {
        if (!values.containsKey(key) && !counters.containsKey(key)) {
            return Boolean.FALSE;
        }
        ttls.put(key, seconds);
        return Boolean.TRUE;
    }

    @Override
    public synchronized String get(String key) {
        return values.get(key);
    }

    @Override
    public synchronized String getDel(String key) {
        ttls.remove(key);
        return values.remove(key);
    }

    @Override
    public synchronized Boolean setNx(String key, String value, long ttlSeconds) {
        setNxCalls.add(new SetNxCall(key, value, ttlSeconds));
        if (values.containsKey(key)) {
            return Boolean.FALSE;
        }
        values.put(key, value);
        ttls.put(key, ttlSeconds);
        return Boolean.TRUE;
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        throw new UnsupportedOperationException("本替身未使用 eval：script=" + script);
    }

    /** 已写入的键（快照）。 */
    public synchronized List<String> keys() {
        return List.copyOf(values.keySet());
    }

    /** 键的 TTL（秒）；未设置返回 {@code null}。 */
    public synchronized Long ttlOf(String key) {
        return ttls.get(key);
    }

    /** 全部 {@code setNx} 调用（断言键形与 TTL 用）。 */
    public synchronized List<SetNxCall> setNxCalls() {
        return List.copyOf(setNxCalls);
    }
}