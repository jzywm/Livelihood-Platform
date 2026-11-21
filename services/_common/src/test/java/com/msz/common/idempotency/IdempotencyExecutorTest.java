package com.msz.common.idempotency;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 3.2 幂等执行器三例：同键重放返回首次结果 / 冲突返回 3008 / 缺键被拒。
 *
 * <p>用内存版 {@link StringRedisOps} fake 驱动真实 {@link RedisIdempotencyStore}，
 * 从而在不引入 Redis 与业务 Mapper 的前提下覆盖真实编解码与状态迁移。</p>
 */
class IdempotencyExecutorTest {

    private final StringRedisOps redis = new InMemoryStringRedisOps();
    private final IdempotencyExecutor executor = new IdempotencyExecutor(new RedisIdempotencyStore(redis));

    @Test
    @DisplayName("3.2: 同键重放返回首次结果，动作不第二次执行")
    void ut_idempotency_replay_returns_first_result() {
        AtomicInteger secondCalls = new AtomicInteger();

        String first = executor.execute("acc.recharge", "key-replay", () -> "{\"no\":\"A#1\"}");
        String replayed = executor.execute("acc.recharge", "key-replay", () -> {
            secondCalls.incrementAndGet();
            return "{\"no\":\"A2\"}";
        });

        assertThat(first).isEqualTo("{\"no\":\"A#1\"}");
        assertThat(replayed).isEqualTo(first);
        assertThat(secondCalls).hasValue(0);
    }

    @Test
    @DisplayName("3.2: 同键跨场景复用返回 3008 幂等冲突")
    void ut_idempotency_conflict_returns_3008() {
        executor.execute("acc.recharge", "key-conflict", () -> "{\"no\":\"B1\"}");

        assertThatThrownBy(() -> executor.execute("acc.withdraw", "key-conflict", () -> "{\"no\":\"B2\"}"))
                .isInstanceOfSatisfying(IdempotencyException.class, ex -> {
                    assertThat(ex.getCode()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
                    assertThat(ex.getCode()).isEqualTo(3008);
                    assertThat(ex.getMessage()).contains("幂等键冲突");
                });
    }

    @Test
    @DisplayName("3.2: 缺幂等键被拒（1001），动作不执行")
    void ut_idempotency_missing_key_rejected() {
        AtomicInteger calls = new AtomicInteger();

        assertThatThrownBy(() -> executor.execute("acc.recharge", "  ", () -> {
            calls.incrementAndGet();
            return "{\"no\":\"C1\"}";
        })).isInstanceOfSatisfying(IdempotencyException.class,
                ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.PARAM_MISSING));

        assertThatThrownBy(() -> executor.execute("acc.recharge", null, () -> {
            calls.incrementAndGet();
            return "{\"no\":\"C2\"}";
        })).isInstanceOfSatisfying(IdempotencyException.class,
                ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.PARAM_MISSING));

        assertThat(calls).hasValue(0);
    }

    @Test
    @DisplayName("3.2: 首次执行失败释放槽位，同键可重试")
    void ut_idempotency_first_failure_releases_slot() {
        assertThatThrownBy(() -> executor.execute("acc.recharge", "key-retry", () -> {
            throw new IllegalStateException("下游失败");
        })).isInstanceOf(IllegalStateException.class);

        assertThat(executor.execute("acc.recharge", "key-retry", () -> "{\"no\":\"D1\"}"))
                .isEqualTo("{\"no\":\"D1\"}");
    }

    /** 内存版 {@link StringRedisOps}：只实现幂等所需的 SET NX / GET / GETDEL 语义。 */
    private static final class InMemoryStringRedisOps implements StringRedisOps {

        private final Map<String, String> store = new HashMap<>();

        @Override
        public Long incr(String key) {
            throw new UnsupportedOperationException("幂等场景不使用 incr");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            return store.containsKey(key);
        }

        @Override
        public String get(String key) {
            return store.get(key);
        }

        @Override
        public String getDel(String key) {
            return store.remove(key);
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            if (store.containsKey(key)) {
                return Boolean.FALSE;
            }
            store.put(key, value);
            return Boolean.TRUE;
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            throw new UnsupportedOperationException("幂等场景不使用 eval");
        }
    }
}
