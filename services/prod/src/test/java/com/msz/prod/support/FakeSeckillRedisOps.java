package com.msz.prod.support;

import com.msz.common.redis.StringRedisOps;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 秒杀链路专用的 {@link StringRedisOps} 测试替身（不连真实 Redis）：按脚本意图实现 Lua 语义。
 *
 * <p><b>为什么另建一个替身</b>：{@link FakeStringRedisOps} 只实现存证链尾那一条「比较并写」脚本
 * （{@code keys.size()==1 && args.size()==4}），秒杀闸门是另一套脚本。本替身按脚本里的
 * {@code -- seckill:gate / seckill:compensate / seckill:voucher} 标记分派，语义与生产脚本逐条对应：</p>
 * <ul>
 *   <li><b>gate</b>：{@code quantity < 1 → -4}；{@code quantity > limit → -2}；
 *       {@code SETNX} 失败（已下单）{@code → -1}；{@code DECRBY} 后 {@code < 0} 则回补并 {@code DEL}
 *       一人一单键 {@code → -3}；成功返回扣减后余量。</li>
 *   <li><b>compensate</b>：{@code INCRBY} 库存 + {@code DEL} 一人一单键。</li>
 *   <li><b>voucher</b>：{@code HSET} 四字段 + {@code EXPIRE}。</li>
 * </ul>
 *
 * <p>{@link #unavailable()} 让所有原语抛异常，用于断言「Redis 不可用即拒绝服务、不降级为无限购」。</p>
 */
public final class FakeSeckillRedisOps implements StringRedisOps {

    /** 一次 {@code eval} 调用的快照（断言脚本内容、key 顺序与参数）。 */
    public record EvalCall(String script, List<String> keys, List<String> args) {
    }

    private final Map<String, String> values = new LinkedHashMap<>();

    private final Map<String, Long> ttls = new LinkedHashMap<>();

    private final Map<String, Map<String, String>> hashes = new LinkedHashMap<>();

    private final List<EvalCall> evalCalls = new ArrayList<>();

    private final List<String> setNxCalls = new ArrayList<>();

    private boolean unavailable;

    /** 模拟 Redis 不可用（之后所有原语抛异常）。 */
    public FakeSeckillRedisOps unavailable() {
        this.unavailable = true;
        return this;
    }

    @Override
    public synchronized Long incr(String key) {
        guard();
        long next = parse(values.getOrDefault(key, "0")) + 1L;
        values.put(key, Long.toString(next));
        return next;
    }

    @Override
    public synchronized Boolean expire(String key, long seconds) {
        guard();
        ttls.put(key, seconds);
        return Boolean.TRUE;
    }

    @Override
    public synchronized String get(String key) {
        guard();
        return values.get(key);
    }

    @Override
    public synchronized String getDel(String key) {
        guard();
        ttls.remove(key);
        return values.remove(key);
    }

    @Override
    public synchronized Boolean setNx(String key, String value, long ttlSeconds) {
        guard();
        setNxCalls.add(key);
        if (values.containsKey(key) || hashes.containsKey(key)) {
            return Boolean.FALSE;
        }
        values.put(key, value);
        ttls.put(key, ttlSeconds);
        return Boolean.TRUE;
    }

    @Override
    public synchronized Object eval(String script, List<String> keys, List<String> args) {
        guard();
        evalCalls.add(new EvalCall(script, List.copyOf(keys), List.copyOf(args)));
        if (script.contains("seckill:gate")) {
            return gate(keys, args);
        }
        if (script.contains("seckill:compensate")) {
            return compensate(keys, args);
        }
        if (script.contains("seckill:voucher")) {
            return voucher(keys, args);
        }
        throw new UnsupportedOperationException("未知脚本（测试替身只实现秒杀三类）: " + script);
    }

    /** 闸门：限购 → 一人一单 SETNX → DECRBY（<0 回补）。 */
    private long gate(List<String> keys, List<String> args) {
        String userKey = keys.get(0);
        String stockKey = keys.get(1);
        long quantity = parse(args.get(0));
        long limit = parse(args.get(1));
        long ttl = parse(args.get(2));
        if (quantity < 1L) {
            return -4L;
        }
        if (limit >= 1L && quantity > limit) {
            return -2L;
        }
        if (values.containsKey(userKey)) {
            return -1L;
        }
        values.put(userKey, Long.toString(quantity));
        ttls.put(userKey, ttl);
        long current = parse(values.getOrDefault(stockKey, "0"));
        long left = current - quantity;
        if (left < 0L) {
            values.put(stockKey, Long.toString(current));
            values.remove(userKey);
            ttls.remove(userKey);
            return -3L;
        }
        values.put(stockKey, Long.toString(left));
        return left;
    }

    /** 回补：INCRBY 库存 + DEL 一人一单键。 */
    private long compensate(List<String> keys, List<String> args) {
        String stockKey = keys.get(0);
        String userKey = keys.get(1);
        long quantity = parse(args.get(0));
        values.put(stockKey, Long.toString(parse(values.getOrDefault(stockKey, "0")) + quantity));
        values.remove(userKey);
        ttls.remove(userKey);
        return 1L;
    }

    /** 凭证：HSET 四字段 + EXPIRE 15 分钟。 */
    private long voucher(List<String> keys, List<String> args) {
        String voucherKey = keys.get(0);
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("actId", args.get(0));
        fields.put("itemId", args.get(1));
        fields.put("quantity", args.get(2));
        fields.put("issued_at", args.get(3));
        hashes.put(voucherKey, fields);
        ttls.put(voucherKey, parse(args.get(4)));
        return 1L;
    }

    /** 库存键当前值（不存在按 0）。 */
    public synchronized long stockOf(String key) {
        return parse(values.getOrDefault(key, "0"));
    }

    /** 键是否存在。 */
    public synchronized boolean present(String key) {
        return values.containsKey(key) || hashes.containsKey(key);
    }

    /** 键 TTL（秒）；未设置返回 {@code null}。 */
    public synchronized Long ttlOf(String key) {
        return ttls.get(key);
    }

    /** 凭证 Hash 字段快照；不存在返回 {@code null}。 */
    public synchronized Map<String, String> hashOf(String key) {
        Map<String, String> fields = hashes.get(key);
        return fields == null ? null : new LinkedHashMap<>(fields);
    }

    public synchronized List<EvalCall> evalCalls() {
        return List.copyOf(evalCalls);
    }

    /** 被 {@code setNx} 尝试写过的键（预热路径的观测点）。 */
    public synchronized List<String> setNxCalls() {
        return List.copyOf(setNxCalls);
    }

    /** 指定脚本标记被 eval 的次数。 */
    public synchronized long evalCount(String marker) {
        return evalCalls.stream().filter(call -> call.script().contains(marker)).count();
    }

    private void guard() {
        if (unavailable) {
            throw new IllegalStateException("Redis 不可用（测试替身）");
        }
    }

    private static long parse(String value) {
        try {
            return Long.parseLong(value == null ? "0" : value.trim());
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}