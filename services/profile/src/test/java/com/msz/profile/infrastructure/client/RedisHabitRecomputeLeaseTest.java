package com.msz.profile.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.redis.StringRedisOps;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.3 验收：Redis 租约实现（{@link RedisHabitRecomputeLease}）的命令口径。
 *
 * <p><b>不依赖真实 Redis</b>：用 {@link StringRedisOps} 的内存替身断言「发出去的是什么命令」——
 * 这正是本类要保证的两件事：{@code SETNX + TTL}（不是无条件 SET），以及释放走
 * <b>校验持有者的 Lua</b>（不是无条件 DEL）。</p>
 */
class RedisHabitRecomputeLeaseTest {

    private static final String KEY = "profile:habit:recompute:20261122001:20261122";

    @Test
    @DisplayName("3.3 获取：走 SET NX + EX，TTL 秒数向上取整（不是无过期的 SET）")
    void acquireUsesSetNxWithTtl() {
        FakeStringRedisOps ops = new FakeStringRedisOps(true);
        RedisHabitRecomputeLease lease = new RedisHabitRecomputeLease(ops);

        assertThat(lease.tryAcquire(KEY, "profile-1:n1", Duration.ofMinutes(1))).isTrue();
        assertThat(ops.setNxCalls).containsExactly(KEY + "|profile-1:n1|60");

        assertThat(lease.tryAcquire(KEY + "2", "profile-1:n2", Duration.ofMillis(1_500))).isTrue();
        assertThat(ops.setNxCalls.get(1)).as("不足 1 秒按 1 秒向上取整，避免 EX 0").endsWith("|2");
    }

    @Test
    @DisplayName("3.3 获取：键已被别人持有则失败（后到者跳过，不重复跑）")
    void acquireFailsWhenHeld() {
        FakeStringRedisOps ops = new FakeStringRedisOps(false);
        RedisHabitRecomputeLease lease = new RedisHabitRecomputeLease(ops);

        assertThat(lease.tryAcquire(KEY, "profile-2:n1", Duration.ofMinutes(1))).isFalse();
        assertThat(ops.setNxCalls).hasSize(1);
    }

    @Test
    @DisplayName("3.3 释放：走校验持有者的 Lua（GET 相等才 DEL），不是无条件 DEL")
    void releaseUsesOwnerCheckedLua() {
        FakeStringRedisOps ops = new FakeStringRedisOps(true);
        ops.evalResult = 1L;
        RedisHabitRecomputeLease lease = new RedisHabitRecomputeLease(ops);

        assertThat(lease.release(KEY, "profile-1:n1")).isTrue();
        assertThat(ops.evalScripts).containsExactly(RedisHabitRecomputeLease.RELEASE_SCRIPT);
        assertThat(ops.evalKeys).containsExactly(KEY);
        assertThat(ops.evalArgs).containsExactly("profile-1:n1");
        assertThat(RedisHabitRecomputeLease.RELEASE_SCRIPT)
                .as("脚本必须比较持有者再删")
                .contains("redis.call('get', KEYS[1]) == ARGV[1]", "redis.call('del', KEYS[1])");
    }

    @Test
    @DisplayName("3.3 释放：持有者不匹配时 Lua 返回 0 → false（不删别人的租约）")
    void releaseByNonOwnerReturnsFalse() {
        FakeStringRedisOps ops = new FakeStringRedisOps(true);
        ops.evalResult = 0L;
        RedisHabitRecomputeLease lease = new RedisHabitRecomputeLease(ops);

        assertThat(lease.release(KEY, "someone-else:n1")).isFalse();
        assertThat(lease.release(" ", "someone-else:n1")).as("空键直接 false，不发命令").isFalse();
        assertThat(ops.evalScripts).hasSize(1);
    }

    @Test
    @DisplayName("3.3 参数非法明确拒绝（不静默生成无 TTL 的租约）")
    void rejectsInvalidArguments() {
        RedisHabitRecomputeLease lease = new RedisHabitRecomputeLease(new FakeStringRedisOps(true));

        assertThatThrownBy(() -> lease.tryAcquire(" ", "o", Duration.ofSeconds(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> lease.tryAcquire(KEY, "o", Duration.ZERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new RedisHabitRecomputeLease(null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    /** {@link StringRedisOps} 的内存替身：只记录调用参数并回放预置结果。 */
    private static final class FakeStringRedisOps implements StringRedisOps {

        private final boolean setNxResult;
        private Object evalResult = 0L;
        private final List<String> setNxCalls = new ArrayList<>();
        private final List<String> evalScripts = new ArrayList<>();
        private final List<String> evalKeys = new ArrayList<>();
        private final List<String> evalArgs = new ArrayList<>();
        private final Map<String, String> store = new HashMap<>();

        private FakeStringRedisOps(boolean setNxResult) {
            this.setNxResult = setNxResult;
        }

        @Override
        public Long incr(String key) {
            throw new UnsupportedOperationException("租约不用 INCR");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            throw new UnsupportedOperationException("租约不续租");
        }

        @Override
        public String get(String key) {
            return store.get(key);
        }

        @Override
        public String getDel(String key) {
            throw new UnsupportedOperationException("租约不用 GETDEL");
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            setNxCalls.add(key + "|" + value + "|" + ttlSeconds);
            if (!setNxResult) {
                return false;
            }
            store.put(key, value);
            return true;
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            evalScripts.add(script);
            evalKeys.addAll(keys);
            evalArgs.addAll(args);
            return evalResult;
        }
    }
}