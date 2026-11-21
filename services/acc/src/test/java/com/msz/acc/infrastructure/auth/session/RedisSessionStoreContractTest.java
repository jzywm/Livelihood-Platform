package com.msz.acc.infrastructure.auth.session;

import com.msz.acc.application.port.SessionStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * {@link RedisSessionStore}（生产实现，{@code StringRedisOps} + Lua）：
 *
 * <ul>
 *   <li><b>端口契约同套直跑</b>：继承 {@link AbstractSessionStoreContractTest}，键构造/TTL/单次使用/
 *       轮换/整族吊销/存储不可用的断言与内存实现**逐条相同**（任务 2.2「两实现通过同一套端口契约测试」）。</li>
 *   <li><b>键构造与 TTL 换算取证</b>：断言真正发给 Redis 的键名与 TTL 秒数（从端口签名看不到）。</li>
 *   <li><b>fail-closed</b>：底层 Redis 抛错 → 统一 {@link SessionStoreUnavailableException}，
 *       不签发、不静默降级（任务 2.3）。</li>
 * </ul>
 */
class RedisSessionStoreContractTest extends AbstractSessionStoreContractTest {

    private FakeRedis redis;

    @Override
    protected SessionStore newStore(MutableClock clock) {
        redis = new FakeRedis(clock);
        return new RedisSessionStore(redis.ops(), clock);
    }

    @Override
    protected SessionStore brokenStore() {
        return new RedisSessionStore(new BrokenOps(), clock);
    }

    @Override
    protected String rawValue(String key) {
        return redis.rawValue(key);
    }

    @Override
    protected long rawTtl(String key) {
        return redis.rawTtl(key);
    }

    @Test
    @DisplayName("ISSUE 脚本：写 acc:session:{fam}（族 JSON）+ acc:refresh:{jti}（值 = familyId），TTL 由绝对毫秒反算为秒")
    void issueScriptWritesContractKeysAndTtlSeconds() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        redis.clearCalls();

        FamilyRecord family = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());
        store.issue(family, "rf-1", 604_800L);

        FakeRedis.Call call = redis.lastOf("ISSUE");
        assertThat(call.key(0)).isEqualTo("acc:session:fam_a");
        assertThat(call.key(1)).isEqualTo("acc:refresh:rf-1");
        assertThat(call.arg(3)).isEqualTo("fam_a");
        assertThat(call.arg(1)).isEqualTo("604800");
        assertThat(call.arg(2)).isEqualTo("604800");
    }

    @Test
    @DisplayName("TTL 换算：已过期的族给 1 秒（Redis 拒收 0/负 TTL，会让键永不过期）")
    void expiredFamilyTtlIsClampedToOneSecond() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        redis.clearCalls();

        FamilyRecord expired = new FamilyRecord("fam_old", 1001L, "CONSUMER", false, T0 - 1_000_000L,
                T0 - 500_000L, FamilyRecord.STATUS_ACTIVE, "rf-old", null, 0L, Map.of(), Map.of());
        store.issue(expired, "rf-old", 604_800L);

        assertThat(redis.lastOf("ISSUE").arg(1)).isEqualTo("1");
    }

    @Test
    @DisplayName("TTL 换算：不足 1 秒的剩余量向上取整为 1 秒（不因截断把键提前判死）")
    void subSecondRemainingRoundsUpToOneSecond() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        redis.clearCalls();

        FamilyRecord almost = new FamilyRecord("fam_near", 1001L, "CONSUMER", false, T0,
                T0 + 400L, FamilyRecord.STATUS_ACTIVE, "rf-near", null, 0L, Map.of(), Map.of());
        store.issue(almost, "rf-near", 604_800L);

        assertThat(redis.lastOf("ISSUE").arg(1)).isEqualTo("1");
    }

    @Test
    @DisplayName("ROTATE 脚本：一次 EVAL 内 CAS 校验 + SET 族键 + DEL 旧映射 + SET 新映射（原子，无孤儿凭据窗口）")
    void rotateScriptIsAtomic() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        FamilyRecord family = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());
        store.issue(family, "rf-1", 604_800L);
        redis.clearCalls();
        String snapshot = redis.rawValue("acc:session:fam_a");

        FamilyRecord rotated = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-2", "rf-1", T0 + 5_000L,
                Map.of("rf-1", T0 + 604_800_000L), Map.of());
        store.rotate(rotated, "rf-2", 604_800L, "rf-1");

        // B11：CAS 需要先取快照（GET），写入本身仍在**一次** EVAL 内完成
        assertThat(redis.calls()).extracting(FakeRedis.Call::script).containsExactly("GET", "ROTATE");
        assertThat(redis.lastOf("ROTATE").keys())
                .containsExactly("acc:session:fam_a", "acc:refresh:rf-2", "acc:refresh:rf-1");
        assertThat(redis.lastOf("ROTATE").arg(0)).as("ARGV[1] = 新族值").contains("\"currentJti\":\"rf-2\"");
        assertThat(redis.lastOf("ROTATE").arg(1)).as("ARGV[2] = 族 TTL 秒（= 族剩余有效期）").isEqualTo("604800");
        assertThat(redis.lastOf("ROTATE").arg(4)).as("ARGV[5] = CAS 期望的族键旧值（快照）").isEqualTo(snapshot);
        assertThat(redis.rawValue("acc:refresh:rf-1")).isNull();
        assertThat(redis.rawValue("acc:refresh:rf-2")).isEqualTo("fam_a");
    }

    @Test
    @DisplayName("B11 CAS 冲突：族键在快照之后被改过 → 脚本返回 0（不覆盖别人的写入），调用方重读后重试成功")
    void casConflictIsDetectedInsteadOfLostUpdate() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        store.issue(new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0, T0 + 604_800_000L,
                FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of()), "rf-1", 604_800L);
        redis.clearCalls();

        // 第一次 EVAL 见到的是「被别人抢先改过」的族键 → 返回 0；随后重读重算 → 第二次写入成功
        redis.failNextCasAttempts(1);
        store.bindAccessJti("fam_a", "at-1", T0 + 900_000L);

        assertThat(redis.calls()).extracting(FakeRedis.Call::script)
                .containsExactly("GET", "CAS_MISS", "GET", "CAS_SET");
        assertThat(store.find("fam_a").accessJtis()).containsKey("at-1");
    }

    @Test
    @DisplayName("§10.1 ROTATE 脚本前置判：族键在 GET 与 EVAL 之间被登出 → 脚本返回 -1，按 REVOKED 终态处置（不重试）")
    void rotateRevokedSentinelIsTerminal() {
        FamilyRecord active = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0, T0 + 604_800_000L,
                FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());
        String activeJson = FamilyRecordJson.encode(active);
        java.util.concurrent.atomic.AtomicInteger evals = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.atomic.AtomicReference<List<String>> lastArgs =
                new java.util.concurrent.atomic.AtomicReference<>();
        SessionStore store = new RedisSessionStore(new SentinelOps(activeJson, evals, lastArgs), clock);

        FamilyRecord rotated = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-2", "rf-1", T0 + 5_000L,
                Map.of("rf-1", T0 + 604_800_000L), Map.of());

        assertThat(store.rotate(rotated, "rf-2", 604_800L, "rf-1")).isEqualTo(RotateResult.REVOKED);
        assertThat(evals).as("吊销是终态：脚本返回 -1 后必须立即返回，不再重读重试").hasValue(1);
        assertThat(lastArgs.get()).as("ARGV[5] = CAS 期望的族键旧值（吊销判定已移入脚本的 cjson 分支）")
                .hasSize(5);
    }

    @Test
    @DisplayName("§10.1 CAS_SET 脚本前置判：族键在 GET 与 EVAL 之间被登出 → 绑定返回 false（不写 jti）")
    void bindRevokedSentinelIsTerminal() {
        FamilyRecord active = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0, T0 + 604_800_000L,
                FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());
        java.util.concurrent.atomic.AtomicInteger evals = new java.util.concurrent.atomic.AtomicInteger();
        SessionStore store = new RedisSessionStore(
                new SentinelOps(FamilyRecordJson.encode(active), evals,
                        new java.util.concurrent.atomic.AtomicReference<>()), clock);

        assertThat(store.bindAccessJti("fam_a", "at-race", T0 + 900_000L)).isFalse();
        assertThat(evals).hasValue(1);
    }

    /** 假端口：GET 永远返回「尚未吊销」的快照，EVAL 一律返回 -1（模拟 GET 与 EVAL 之间发生的登出）。 */
    private static final class SentinelOps implements com.msz.common.redis.StringRedisOps {

        private final String getValue;
        private final java.util.concurrent.atomic.AtomicInteger evals;
        private final java.util.concurrent.atomic.AtomicReference<List<String>> lastArgs;

        SentinelOps(String getValue, java.util.concurrent.atomic.AtomicInteger evals,
                    java.util.concurrent.atomic.AtomicReference<List<String>> lastArgs) {
            this.getValue = getValue;
            this.evals = evals;
            this.lastArgs = lastArgs;
        }

        @Override
        public String get(String key) {
            return getValue;
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            evals.incrementAndGet();
            lastArgs.set(List.copyOf(args));
            return -1L;
        }

        @Override
        public Long incr(String key) {
            throw new UnsupportedOperationException("会话存储不使用 INCR");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            throw new UnsupportedOperationException("会话存储不使用 EXPIRE");
        }

        @Override
        public String getDel(String key) {
            throw new UnsupportedOperationException("会话存储不使用 GETDEL");
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            throw new UnsupportedOperationException("会话存储不使用 SETNX");
        }
    }

    @Test
    @DisplayName("CONSUME 脚本：存在则删并返回 1，第二次返回 0（单次使用的原子边界）")
    void consumeScriptIsAtomicSingleUse() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        store.issue(new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0, T0 + 604_800_000L,
                FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of()), "rf-1", 604_800L);
        redis.clearCalls();

        assertThat(store.consume("rf-1")).isTrue();
        assertThat(redis.lastOf("CONSUME_HIT").key(0)).isEqualTo("acc:refresh:rf-1");
        assertThat(store.consume("rf-1")).isFalse();
        assertThat(redis.lastOf("CONSUME_MISS")).isNotNull();
    }

    @Test
    @DisplayName("§4.2 REVOKE_ALL 脚本：一次 EVAL 内完成 CAS + 写名单 + 置 REVOKED（键名/TTL 仍是网关契约）")
    void revokeAllScriptIsSingleAtomicEval() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        FamilyRecord family = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0, T0 + 604_800_000L,
                FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());
        store.issue(family, "rf-1", 604_800L);
        store.bindAccessJti("fam_a", "at-1", T0 + 900_000L);
        redis.clearCalls();

        SessionStore.RevocationOutcome outcome = store.revokeAll("fam_a", "at-req", 880L);

        assertThat(outcome.familyFound()).isTrue();
        assertThat(outcome.revokedNow()).isTrue();
        assertThat(redis.calls()).extracting(FakeRedis.Call::script)
                .as("读快照 + 一次 EVAL（名单与状态在同一次脚本内落地）")
                .containsExactly("GET", "REVOKE_ALL_NEW");
        FakeRedis.Call call = redis.lastOf("REVOKE_ALL_NEW");
        assertThat(call.key(0)).isEqualTo("acc:session:fam_a");
        assertThat(call.arg(2)).as("ARGV[3] = 请求携带的 jti").isEqualTo("at-req");
        assertThat(call.arg(3)).as("ARGV[4] = 其剩余秒数").isEqualTo("880");
        assertThat(call.arg(4)).as("ARGV[5] = 新的族值（REVOKED）").contains("\"status\":\"REVOKED\"");
        assertThat(call.arg(6)).as("ARGV[7] = 吊销名单键前缀（单一来源，脚本不再硬编码键名）")
                .isEqualTo(SessionStore.REVOKED_KEY_PREFIX);
        assertThat(call.arg(7)).as("ARGV[8] = 名单占位值（同样来自端口常量，脚本不硬编码）")
                .isEqualTo(SessionStore.REVOKED_VALUE);
        assertThat(redis.rawValue("revoked:jti:at-1")).isEqualTo("1");
        assertThat(redis.rawValue("revoked:jti:at-req")).isEqualTo("1");
        assertThat(redis.rawTtl("revoked:jti:at-req")).isEqualTo(880L);
        assertThat(redis.rawValue("acc:session:fam_a")).contains("\"status\":\"REVOKED\"");
    }

    @Test
    @DisplayName("REVOKE 脚本：逐条 SET revoked:jti:{jti} 占位值 1 + TTL = 剩余有效期（网关共享契约）")
    void revokeScriptUsesGatewayContract() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        redis.clearCalls();

        store.revoke(List.of(new AccessJti("jti-a", 900L)));

        FakeRedis.Call call = redis.lastOf("REVOKE");
        assertThat(call.key(0)).isEqualTo("revoked:jti:jti-a");
        assertThat(call.arg(0)).isEqualTo("1");
        assertThat(call.arg(1)).isEqualTo("900");
        assertThat(redis.rawTtl("revoked:jti:jti-a")).isEqualTo(900L);
    }

    @Test
    @DisplayName("族记录读回：GET acc:session:{fam} 的值可被解码为族记录（键值格式与内存实现一致）")
    void familyRecordRoundTripsThroughRedisValue() {
        SessionStore store = new RedisSessionStore(redis.ops(), clock);
        FamilyRecord family = new FamilyRecord("fam_a", 1001L, "MERCHANT", true, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of("rf-0", T0 + 1000L), Map.of());
        store.issue(family, "rf-1", 604_800L);

        FamilyRecord back = store.find("fam_a");

        assertThat(back).isEqualTo(family);
    }

    @Test
    @DisplayName("2.3 fail-closed：Redis 读/写/脚本抛错 → SessionStoreUnavailableException（不静默放行）")
    void redisFailureFailsFast() {
        SessionStore store = new RedisSessionStore(new BrokenOps(), clock);
        FamilyRecord family = new FamilyRecord("fam_a", 1001L, "CONSUMER", false, T0,
                T0 + 604_800_000L, FamilyRecord.STATUS_ACTIVE, "rf-1", null, 0L, Map.of(), Map.of());

        assertThatThrownBy(store::ping).isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.find("fam_a")).isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.issue(family, "rf-1", 604_800L))
                .isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.consume("rf-1")).isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.revoke(List.of(new AccessJti("jti-a", 900L))))
                .isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.markRevoked("fam_a"))
                .isInstanceOf(SessionStoreUnavailableException.class);
        assertThatThrownBy(() -> store.revokeAll("fam_a", "jti-a", 900L))
                .isInstanceOf(SessionStoreUnavailableException.class);
    }

    /** 一律抛错的端口实现，模拟 Redis 连接失败/超时（fail-closed 触发源）。 */
    private static final class BrokenOps implements com.msz.common.redis.StringRedisOps {

        @Override
        public Long incr(String key) {
            throw new IllegalStateException("Redis 连接失败");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            throw new IllegalStateException("Redis 连接失败");
        }

        @Override
        public String get(String key) {
            throw new IllegalStateException("Redis 连接失败");
        }

        /** 故障替身：GETDEL 同样抛错（不得因补齐接口而变成可用实现）。 */
        @Override
        public String getDel(String key) {
            throw new IllegalStateException("Redis 连接失败");
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            throw new IllegalStateException("Redis 连接失败");
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            throw new IllegalStateException("Redis 连接失败");
        }
    }
}
