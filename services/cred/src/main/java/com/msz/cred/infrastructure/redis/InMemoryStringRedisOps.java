package com.msz.cred.infrastructure.redis;

import com.msz.common.redis.StringRedisOps;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * {@link StringRedisOps} 内存实现：无 Redis 时的本地/测试兜底，非生产幂等形态。
 *
 * <p>语义对齐 Redis 同名命令：SET NX + EX 的「不存在才写入」与 GETDEL 的「取出即删除」都以
 * {@code synchronized} 串行化保证原子；TTL 用 {@code System#currentTimeMillis} 惰性过期。
 * {@code eval} 对任何脚本一律抛 {@link UnsupportedOperationException}——CRED 的幂等链路
 * 不依赖 Lua 脚本。进程内实现重启即失忆、多副本不共享，只用于单测与无 Redis 的本地演练。</p>
 */
public final class InMemoryStringRedisOps implements StringRedisOps {

    private final ConcurrentHashMap<String, String> store = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> expiresAt = new ConcurrentHashMap<>();

    @Override
    public Long incr(String key) {
        String current = get(key);
        long value = current == null ? 0L : Long.parseLong(current);
        value++;
        store.put(key, String.valueOf(value));
        expiresAt.remove(key);
        return value;
    }

    @Override
    public Boolean expire(String key, long seconds) {
        if (store.containsKey(key)) {
            expiresAt.put(key, System.currentTimeMillis() + seconds * 1000L);
            return true;
        }
        return false;
    }

    @Override
    public String get(String key) {
        Long expireAt = expiresAt.get(key);
        if (expireAt != null && expireAt <= System.currentTimeMillis()) {
            store.remove(key);
            expiresAt.remove(key);
            return null;
        }
        return store.get(key);
    }

    /** GETDEL 原子语义：synchronized 串行化「取出即删除」，并发同 key 至多一个调用者取到值。 */
    @Override
    public synchronized String getDel(String key) {
        String value = get(key);
        if (value != null) {
            store.remove(key);
            expiresAt.remove(key);
        }
        return value;
    }

    /** SET NX + EX 原子语义：synchronized 串行化「不存在才写入」，并发同 key 至多一次成功。 */
    @Override
    public synchronized Boolean setNx(String key, String value, long ttlSeconds) {
        if (get(key) != null) {
            return false;
        }
        store.put(key, value);
        expiresAt.put(key, System.currentTimeMillis() + ttlSeconds * 1000L);
        return true;
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        throw new UnsupportedOperationException("内存兜底不支持任何 Lua 脚本");
    }
}