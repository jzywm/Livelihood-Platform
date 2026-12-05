package com.msz.delivery.infrastructure.redis;

import com.msz.common.redis.StringRedisOps;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * {@link StringRedisOps} 的进程内实现：本机没有 Redis 时的兜底（父 agent 裁决 R1 / E-53）。
 *
 * <p><b>边界（必须让调用方看见）</b>：状态只存在当前 JVM 内，进程重启即丢、多副本之间互不可见。
 * 因此它只适用于本地演示/单实例：实时位置退化为进程内、心跳去重只在单实例内生效；生产必须注入
 * {@code DELIVERY_REDIS_URI} 换用 {@code LettuceStringRedisOps}。装配处会打 WARN，本类不静默假装
 * 「像 Redis 一样安全」。</p>
 *
 * <p><b>语义对齐</b>：</p>
 * <ul>
 *   <li>{@code set} / {@code setNx} 的 TTL 单位为秒且必须为正（Redis 的 {@code SET ... EX 0} 本身非法，
 *       这里同步抛 {@link IllegalArgumentException}，不静默当成永不过期）；</li>
 *   <li>{@code incr} 保留已有 TTL（与 Redis {@code INCR} 一致）；</li>
 *   <li>{@code expire(key, seconds)} 在 {@code seconds <= 0} 时等价删除并返回 {@code true}；</li>
 *   <li>{@code get} 惰性清理过期键；{@code getDel} 串行化，保证并发下同键至多一个调用者取到值。</li>
 * </ul>
 *
 * <p><b>不仿真 Lua</b>：{@code eval} 直接抛 {@link UnsupportedOperationException}。DELIVERY 不依赖 Lua
 * ——同单轨迹串行用数据库行锁（design D9），心跳去重用 {@code setNx}（D11）；需要脚本时说明设计已变，
 * 应改用真实 Redis 并在此登记，而不是在本类里写半套解释器。</p>
 */
public final class InMemoryStringRedisOps implements StringRedisOps {

    private final ConcurrentHashMap<String, String> values = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> expiresAt = new ConcurrentHashMap<>();

    @Override
    public synchronized Long incr(String key) {
        String current = live(key);
        long next = (current == null ? 0L : Long.parseLong(current)) + 1L;
        values.put(key, Long.toString(next));
        // 保留已有 TTL：Redis INCR 不改变键的过期时间
        return next;
    }

    @Override
    public synchronized Boolean expire(String key, long seconds) {
        if (live(key) == null) {
            return false;
        }
        if (seconds <= 0L) {
            values.remove(key);
            expiresAt.remove(key);
            return true;
        }
        expiresAt.put(key, System.currentTimeMillis() + seconds * 1000L);
        return true;
    }

    @Override
    public String get(String key) {
        return live(key);
    }

    @Override
    public synchronized String getDel(String key) {
        String value = live(key);
        if (value != null) {
            values.remove(key);
            expiresAt.remove(key);
        }
        return value;
    }

    @Override
    public synchronized Boolean setNx(String key, String value, long ttlSeconds) {
        requirePositiveTtl(ttlSeconds);
        if (live(key) != null) {
            return false;
        }
        values.put(key, value);
        expiresAt.put(key, System.currentTimeMillis() + ttlSeconds * 1000L);
        return true;
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        throw new UnsupportedOperationException(
                "进程内 StringRedisOps 不仿真 Lua：DELIVERY 不依赖脚本（D9 用数据库行锁、D11 用 setNx）；"
                        + "需要 EVAL 请配置 delivery.redis.uri 使用 Lettuce 实现");
    }

    @Override
    public synchronized void set(String key, String value, long ttlSeconds) {
        requirePositiveTtl(ttlSeconds);
        values.put(key, value);
        expiresAt.put(key, System.currentTimeMillis() + ttlSeconds * 1000L);
    }

    /**
     * 当前存活键数（诊断用；仅供测试与本地排查，不属于 {@link StringRedisOps} 契约）。
     *
     * @return 未过期的键数量
     */
    public int size() {
        return (int) values.keySet().stream().filter(key -> live(key) != null).count();
    }

    /** 清空（诊断/测试用；进程重启等价效果，不属于接口契约）。 */
    public synchronized void clear() {
        values.clear();
        expiresAt.clear();
    }

    /** 读取存活值：已过期则顺手清理并返回 {@code null}。 */
    private String live(String key) {
        Long expireAt = expiresAt.get(key);
        if (expireAt != null && expireAt <= System.currentTimeMillis()) {
            values.remove(key);
            expiresAt.remove(key);
            return null;
        }
        return values.get(key);
    }

    /** TTL 必须为正：与 Redis 的 {@code SET ... EX 0} 非法保持一致，不静默改成永不过期。 */
    private static void requirePositiveTtl(long ttlSeconds) {
        if (ttlSeconds <= 0L) {
            throw new IllegalArgumentException("ttlSeconds 必须为正: " + ttlSeconds);
        }
    }
}