package com.msz.prod.support;

import com.msz.common.redis.StringRedisOps;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * {@link StringRedisOps} 的内存测试替身：实现六个原语，**不连真实 Redis**。
 *
 * <p>{@code eval} 只实现存证链尾用的「比较并写」脚本语义（入参约定：
 * {@code args = [expectedTail, newTail, ttlSeconds, genesisHash]}，返回 {@code 1L} 成功 / {@code 0L} 冲突），
 * 并记录每次调用的 {@code script/keys/args}，供断言链尾键与参数顺序。</p>
 */
public final class FakeStringRedisOps implements StringRedisOps {

    /** 一次 {@code eval} 调用的快照。 */
    public record EvalCall(String script, List<String> keys, List<String> args) {
    }

    private final Map<String, String> values = new LinkedHashMap<>();
    private final Map<String, Long> ttls = new HashMap<>();
    private final Map<String, Long> counters = new HashMap<>();
    private final List<EvalCall> evalCalls = new ArrayList<>();

    @Override
    public synchronized Long incr(String key) {
        long next = counters.merge(key, 1L, Long::sum);
        return next;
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
        if (values.containsKey(key)) {
            return Boolean.FALSE;
        }
        values.put(key, value);
        ttls.put(key, ttlSeconds);
        return Boolean.TRUE;
    }

    @Override
    public synchronized Object eval(String script, List<String> keys, List<String> args) {
        evalCalls.add(new EvalCall(script, List.copyOf(keys), List.copyOf(args)));
        if (keys.size() != 1 || args.size() != 4) {
            throw new UnsupportedOperationException(
                    "测试替身只实现存证链尾的比较并写脚本，实际 keys=" + keys + " args=" + args);
        }
        String key = keys.get(0);
        String expected = args.get(0);
        String next = args.get(1);
        long ttlSeconds = Long.parseLong(args.get(2));
        String genesis = args.get(3);

        String current = values.get(key);
        if (current == null) {
            if (!expected.equals(genesis)) {
                return 0L;
            }
            current = expected;
        }
        if (!current.equals(expected)) {
            return 0L;
        }
        values.put(key, next);
        ttls.put(key, ttlSeconds);
        return 1L;
    }

    /** 当前已写入的键（快照）。 */
    public synchronized List<String> keys() {
        return List.copyOf(values.keySet());
    }

    /** 键的 TTL（秒）；未设置返回 {@code null}。 */
    public synchronized Long ttlOf(String key) {
        return ttls.get(key);
    }

    /** 直接写入一个值（用于「链尾已被别人推进」等前置状态）。 */
    public synchronized void put(String key, String value) {
        values.put(key, value);
    }

    public synchronized List<EvalCall> evalCalls() {
        return List.copyOf(evalCalls);
    }
}