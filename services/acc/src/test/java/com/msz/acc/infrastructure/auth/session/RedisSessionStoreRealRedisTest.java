package com.msz.acc.infrastructure.auth.session;

import com.msz.acc.application.port.SessionStore;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisURI;
import io.lettuce.core.ScoredValue;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * **真实 Redis 上执行 {@link RedisSessionStore} 的四个 Lua 脚本**（run 3 收尾验证）。
 *
 * <p>为什么需要它：{@code FakeRedis} 只按脚本常量匹配、从不执行 Lua，因此
 * {@code cjson.decode} 的取值、{@code 'access%.'} 键匹配、{@code math.ceil}/{@code string.format}
 * 的参数形态、以及「名单键 = 前缀 .. jti」的拼接全都只在真机上才被真正跑过。本用例把它们钉成
 * 回归防线：连不上真实 Redis 时按 {@code -Dacc.redis.real} 处置——缺省逐条跳过并打印端点与原因，
 * {@code required}（CI）则直接判红，绝不改弱断言。</p>
 *
 * <p><b>Redis 使用纪律</b>：只连 DB {@value #DB}（{@link RedisURI} 指定 database），结束按唯一 tag
 * 扫描并删除本用例写入的键（{@code FLUSHALL} 不使用，DB 0 不触碰）。</p>
 */
class RedisSessionStoreRealRedisTest {

    /**
     * 真实 Redis 端点：可用 {@code -Dacc.redis.host} / {@code -Dacc.redis.port} 覆盖（CI 容器、WSL、外部实例）。
     *
     * <p>默认值沿用本机 WSL2 形态（Windows 侧 NAT 暴露 {@code 127.0.0.1:6379}），单测与无参构建行为不变。</p>
     */
    private static final String HOST = System.getProperty("acc.redis.host", "127.0.0.1").trim();
    private static final int PORT = Integer.getInteger("acc.redis.port", 6379);

    /**
     * 真实 Redis 用例的开关：{@code off} 关闭；{@code required} 不可用即**失败**（CI 用）；
     * 其它/缺省 = 不可用时逐条跳过并打印端点与原因。
     *
     * <p>为什么需要 {@code required}：跳过是绿色的，CI 若用默认开关，Redis 服务没起来时
     * 整组 Lua 断言会被静默跳过而构建仍绿——那等于没有回归防线（评审 I2）。CI 必须用
     * {@code -Dacc.redis.real=required} 把这组用例变成硬门禁。</p>
     */
    private static final String MODE = System.getProperty("acc.redis.real", "auto").trim();

    /** required：连不上即判红，而不是静默跳过。 */
    private static final boolean REQUIRED = MODE.equalsIgnoreCase("required");

    /** **只允许**操作 DB 14（DB 0 属其他环境，禁止触碰）。 */
    private static final int DB = 14;

    private static final long REFRESH_TTL_SECONDS = 604_800L;

    private static RedisClient client;
    private static StatefulRedisConnection<String, String> conn;
    private static RedisCommands<String, String> redis;
    private static RedisSessionStore store;

    /** 本次运行的唯一标记：所有键都带它，收尾按它精确清理。 */
    private static String tag;

    /** 不可用原因（非 null 时各用例逐条 skip，绝不伪造通过）。 */
    private static String unavailable;

    @BeforeAll
    static void connect() {
        if (MODE.equalsIgnoreCase("off")) {
            unavailable = "真实 Redis 用例已按 -Dacc.redis.real=off 关闭（端点 " + HOST + ":" + PORT + " DB" + DB + "）";
            return;
        }
        try {
            client = RedisClient.create(RedisURI.builder()
                    .withHost(HOST).withPort(PORT).withDatabase(DB)
                    .withTimeout(Duration.ofSeconds(2)).build());
            conn = client.connect();
            conn.sync().ping();
        } catch (Exception e) {
            String reason = "真实 Redis 不可用（端点 " + HOST + ":" + PORT + " DB" + DB + "）原因："
                    + e.getClass().getSimpleName() + " " + e.getMessage();
            if (REQUIRED) {
                // required（CI）：连不上即失败，绝不以「跳过」换取绿色构建
                throw new IllegalStateException("[acc.redis.real=required] " + reason, e);
            }
            // 无 Redis 环境（本地默认）→ 逐条跳过并打印端点与原因；绝不伪造通过
            unavailable = reason;
            return;
        }
        redis = conn.sync();
        store = new RedisSessionStore(new RealOps(), System::currentTimeMillis);
        tag = Long.toString(System.nanoTime());
    }

    /** 逐条跳过（而不是 @BeforeAll 里 abort）：使「无 Redis」时 surefire 明确报 Skipped 并打印原因。 */
    @org.junit.jupiter.api.BeforeEach
    void requireRealRedis() {
        if (unavailable != null) {
            System.out.println("[real-redis] SKIP " + getClass().getSimpleName() + "： " + unavailable);
        }
        Assumptions.assumeTrue(unavailable == null, () -> unavailable);
    }

    @AfterAll
    static void disconnect() {
        if (conn == null) {
            return;
        }
        try {
            if (tag != null) {
                List<String> keys = new ArrayList<>(redis.keys("*" + tag + "*"));
                if (!keys.isEmpty()) {
                    redis.del(keys.toArray(new String[0]));
                }
            }
        } catch (RuntimeException ignored) {
            // 收尾清理：忽略（不掩盖用例结论）
        } finally {
            conn.close();
            client.shutdown();
        }
    }

    // ---------- 夹具 ----------

    private String familyId(String suffix) {
        return "fam_rt_" + tag + "_" + suffix;
    }

    private String jti(String suffix) {
        return "rf_rt_" + tag + "_" + suffix;
    }

    private String accessJti(String suffix) {
        return "at_rt_" + tag + "_" + suffix;
    }

    private String familyKey(String familyId) {
        return SessionStore.FAMILY_KEY_PREFIX + familyId;
    }

    /** 建一条真实族（走生产 ISSUE 脚本），返回族 ID。 */
    private String newFamily(String suffix) {
        String familyId = familyId(suffix);
        long now = System.currentTimeMillis();
        String refreshJti = jti(suffix);
        store.issue(new FamilyRecord(familyId, 1001L, "CONSUMER", false, now,
                now + REFRESH_TTL_SECONDS * 1000L, FamilyRecord.STATUS_ACTIVE, refreshJti, null, 0L,
                Map.of(), Map.of()), refreshJti, REFRESH_TTL_SECONDS);
        return familyId;
    }

    private static long ttlSecondsFrom(long expiresAtMillis) {
        long remaining = expiresAtMillis - System.currentTimeMillis();
        return Math.max(1L, (remaining + 999L) / 1000L);
    }

    /**
     * 整族吊销脚本的入参（与 {@link RedisSessionStore#revokeAll} 完全一致，共 8 个 ARGV）。
     *
     * <p>ARGV[8] 是名单占位值 {@link SessionStore#REVOKED_VALUE}，缺一不可：脚本按
     * {@code ARGV[8]} 写 {@code revoked:jti:{jti}} 的值，少传即 null → Redis 报
     * {@code ERR Lua redis lib command arguments must be strings or integers}。</p>
     */
    private List<String> revokeAllArgs(FamilyRecord live, String requestJti, long requestRemainingSeconds,
                                       String revokedJson, long familyTtlSeconds) {
        return List.of(revokedJsonBase(live), String.valueOf(System.currentTimeMillis()),
                requestJti == null ? "" : requestJti, String.valueOf(Math.max(requestRemainingSeconds, 1L)),
                revokedJson, String.valueOf(familyTtlSeconds), SessionStore.REVOKED_KEY_PREFIX,
                SessionStore.REVOKED_VALUE);
    }

    /** 脚本 ARGV[1] 必须是「当前族键串」——直接从 Redis 读，保证 CAS 命中。 */
    private String revokedJsonBase(FamilyRecord live) {
        return redis.get(SessionStore.FAMILY_KEY_PREFIX + live.familyId());
    }

    private static String revokedJson(FamilyRecord live) {
        return FamilyRecordJson.encode(new FamilyRecord(live.familyId(), live.accountId(), live.role(),
                live.mfa(), live.createdAtMillis(), live.expiresAtMillis(), FamilyRecord.STATUS_REVOKED,
                live.currentJti(), live.previousJti(), live.previousValidUntilMillis(),
                live.rotatedJtis(), live.accessJtis()));
    }

    // ---------- ① + ② REVOKE_ALL ----------

    @Test
    @DisplayName("① 真机 REVOKE_ALL：返回 1，逐条写 revoked:jti:{jti}=1（TTL=ceil(剩余/1000)），族转 REVOKED、已过期 jti 不写")
    void revokeAllScriptWritesListAndFlipsStatus() {
        String familyId = newFamily("revoke");
        String familyKey = familyKey(familyId);
        long now = System.currentTimeMillis();
        long liveExpiry = now + 900_000L;
        long expiredExpiry = now - 5_000L;
        String live = accessJti("live");
        String expired = accessJti("expired");
        String extra = accessJti("extra");
        Map<String, Long> access = new LinkedHashMap<>();
        access.put(expired, expiredExpiry);
        access.put(live, liveExpiry);
        FamilyRecord fixture = new FamilyRecord(familyId, 1001L, "CONSUMER", false, now,
                now + REFRESH_TTL_SECONDS * 1000L, FamilyRecord.STATUS_ACTIVE, jti("revoke"), null, 0L,
                Map.of(), access);
        // 直接写入夹具（bindAccessJti 会剪掉已过期条目，这里要验证脚本自己的过滤）
        redis.set(familyKey, FamilyRecordJson.encode(fixture), io.lettuce.core.SetArgs.Builder.ex(
                ttlSecondsFrom(fixture.expiresAtMillis())));

        long familyTtl = ttlSecondsFrom(fixture.expiresAtMillis());
        Object result = redis.eval(RedisSessionStore.REVOKE_ALL_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey}, revokeAllArgs(fixture, extra, 880L, revokedJson(fixture), familyTtl)
                        .toArray(new String[0]));

        assertThat(((Number) result).longValue()).as("首次整族吊销必须返回 1").isEqualTo(1L);
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + live)).isEqualTo(SessionStore.REVOKED_VALUE);
        long liveTtl = redis.ttl(SessionStore.REVOKED_KEY_PREFIX + live);
        System.out.println("[real-redis] revoked:jti:" + live + " TTL=" + liveTtl
                + " expected=" + ttlSecondsFrom(liveExpiry));
        assertThat(liveTtl).isBetween(ttlSecondsFrom(liveExpiry) - 2, ttlSecondsFrom(liveExpiry));
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + extra)).isEqualTo(SessionStore.REVOKED_VALUE);
        assertThat(redis.ttl(SessionStore.REVOKED_KEY_PREFIX + extra)).isEqualTo(880L);
        assertThat(redis.exists(SessionStore.REVOKED_KEY_PREFIX + expired))
                .as("已过期的 access.* 不得写名单").isZero();
        String revokedValue = redis.get(familyKey);
        assertThat(revokedValue).contains("\"status\":\"" + FamilyRecord.STATUS_REVOKED + "\"");
        System.out.println("[real-redis] family TTL=" + redis.ttl(familyKey) + " expected≈" + familyTtl);
        assertThat(redis.ttl(familyKey)).isBetween(familyTtl - 2, familyTtl);
        assertThat(redis.get(SessionStore.REFRESH_KEY_PREFIX + jti("revoke"))).isEqualTo(familyId);

        // ② 幂等：再跑一次 → -1，仍补写名单（新 extra2）
        String extra2 = accessJti("extra2");
        Object second = redis.eval(RedisSessionStore.REVOKE_ALL_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey}, List.of(revokedValue, String.valueOf(System.currentTimeMillis()),
                        extra2, "100", revokedValue, String.valueOf(familyTtl),
                        SessionStore.REVOKED_KEY_PREFIX, SessionStore.REVOKED_VALUE).toArray(new String[0]));
        assertThat(((Number) second).longValue()).as("本就 REVOKED → 脚本返回 -1（幂等）").isEqualTo(-1L);
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + extra2)).isEqualTo(SessionStore.REVOKED_VALUE);
    }

    @Test
    @DisplayName("① 生产路径 store.revokeAll：当前族记录的 jti + 请求 jti 全部入名单，状态翻转（前缀参数生效）")
    void revokeAllThroughStoreWritesEveryJti() {
        String familyId = newFamily("viaStore");
        String live = accessJti("v1");
        String race = accessJti("v2");
        long expiresAt = System.currentTimeMillis() + 900_000L;
        assertThat(store.bindAccessJti(familyId, live, expiresAt)).isTrue();
        assertThat(store.bindAccessJti(familyId, race, expiresAt)).isTrue();

        SessionStore.RevocationOutcome outcome = store.revokeAll(familyId, accessJti("req"), 800L);

        assertThat(outcome.familyFound()).isTrue();
        assertThat(outcome.revokedNow()).isTrue();
        assertThat(outcome.revokedJtis()).isEqualTo(3);
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + live)).isEqualTo("1");
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + race)).isEqualTo("1");
        assertThat(redis.get(SessionStore.REVOKED_KEY_PREFIX + accessJti("req"))).isEqualTo("1");
        System.out.println("[real-redis] store.revokeAll TTL(live)=" + redis.ttl(SessionStore.REVOKED_KEY_PREFIX + live)
                + " TTL(req)=" + redis.ttl(SessionStore.REVOKED_KEY_PREFIX + accessJti("req")));
        assertThat(store.find(familyId).revoked()).isTrue();
        assertThat(store.revokeAll(familyId, null, 0L).revokedNow()).as("第二次幂等").isFalse();
    }

    // ---------- ③ ROTATE 对吊销族 ----------

    @Test
    @DisplayName("③ 真机 ROTATE：族已 REVOKED → 返回 -1 且零写入（族键与 refresh 键调用前后完全一致）")
    void rotateScriptRefusesRevokedFamilyWithoutWriting() {
        String familyId = newFamily("rotateRevoked");
        String familyKey = familyKey(familyId);
        // 先把族置为 REVOKED（直接改夹具里的 status，避免依赖被测链路）
        FamilyRecord live = FamilyRecordJson.decode(redis.get(familyKey));
        redis.set(familyKey, revokedJson(live), io.lettuce.core.SetArgs.Builder.ex(
                ttlSecondsFrom(live.expiresAtMillis())));
        String beforeFamily = redis.get(familyKey);
        String beforeOldRefresh = redis.get(SessionStore.REFRESH_KEY_PREFIX + jti("rotateRevoked"));

        FamilyRecord rotated = new FamilyRecord(familyId, 1001L, "CONSUMER", false, live.createdAtMillis(),
                System.currentTimeMillis() + REFRESH_TTL_SECONDS * 1000L, FamilyRecord.STATUS_ACTIVE,
                jti("rotateRevoked2"), jti("rotateRevoked"), System.currentTimeMillis() + 5_000L,
                Map.of(jti("rotateRevoked"), live.expiresAtMillis()), Map.of());
        Object result = redis.eval(RedisSessionStore.ROTATE_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey, SessionStore.REFRESH_KEY_PREFIX + jti("rotateRevoked2"),
                        SessionStore.REFRESH_KEY_PREFIX + jti("rotateRevoked")},
                FamilyRecordJson.encode(rotated), String.valueOf(ttlSecondsFrom(rotated.expiresAtMillis())),
                String.valueOf(REFRESH_TTL_SECONDS), familyId, beforeFamily);

        assertThat(((Number) result).longValue()).as("cjson 判 status=REVOKED → 返回 -1").isEqualTo(-1L);
        assertThat(redis.get(familyKey)).as("零写入：族键原样").isEqualTo(beforeFamily);
        assertThat(redis.get(SessionStore.REFRESH_KEY_PREFIX + jti("rotateRevoked")))
                .as("零写入：旧 refresh 映射仍在").isEqualTo(beforeOldRefresh);
        assertThat(redis.exists(SessionStore.REFRESH_KEY_PREFIX + jti("rotateRevoked2"))).isZero();
    }

    // ---------- ④ ROTATE 正常 ----------

    @Test
    @DisplayName("④ 真机 ROTATE：返回 1，refresh 映射从旧 jti 迁到新 jti，族记录指向新 jti")
    void rotateScriptMovesRefreshMapping() {
        String familyId = newFamily("rotate");
        String familyKey = familyKey(familyId);
        FamilyRecord live = FamilyRecordJson.decode(redis.get(familyKey));
        String newJti = jti("rotate2");
        FamilyRecord rotated = new FamilyRecord(familyId, 1001L, "CONSUMER", false, live.createdAtMillis(),
                System.currentTimeMillis() + REFRESH_TTL_SECONDS * 1000L, FamilyRecord.STATUS_ACTIVE,
                newJti, jti("rotate"), System.currentTimeMillis() + 5_000L,
                Map.of(jti("rotate"), live.expiresAtMillis()), Map.of());

        Object result = redis.eval(RedisSessionStore.ROTATE_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey, SessionStore.REFRESH_KEY_PREFIX + newJti,
                        SessionStore.REFRESH_KEY_PREFIX + jti("rotate")},
                FamilyRecordJson.encode(rotated), String.valueOf(ttlSecondsFrom(rotated.expiresAtMillis())),
                String.valueOf(REFRESH_TTL_SECONDS), familyId, redis.get(familyKey));

        assertThat(((Number) result).longValue()).isEqualTo(1L);
        assertThat(redis.get(SessionStore.REFRESH_KEY_PREFIX + jti("rotate"))).isNull();
        assertThat(redis.get(SessionStore.REFRESH_KEY_PREFIX + newJti)).isEqualTo(familyId);
        assertThat(redis.get(familyKey)).contains(newJti);
        System.out.println("[real-redis] rotate: old mapping TTL=" + redis.ttl(SessionStore.REFRESH_KEY_PREFIX
                + newJti) + " family TTL=" + redis.ttl(familyKey));
    }

    // ---------- ⑤ CAS_SET 对吊销族 ----------

    @Test
    @DisplayName("⑤ 真机 CAS_SET：族键已 REVOKED → 返回 -1 且不覆盖（绑定路径据此拒绝签发）")
    void casSetScriptRefusesRevokedFamily() {
        String familyId = newFamily("cas");
        String familyKey = familyKey(familyId);
        FamilyRecord live = FamilyRecordJson.decode(redis.get(familyKey));
        redis.set(familyKey, revokedJson(live), io.lettuce.core.SetArgs.Builder.ex(
                ttlSecondsFrom(live.expiresAtMillis())));
        String before = redis.get(familyKey);

        Object result = redis.eval(RedisSessionStore.CAS_SET_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey}, before, FamilyRecordJson.encode(live),
                String.valueOf(ttlSecondsFrom(live.expiresAtMillis())));

        assertThat(((Number) result).longValue()).isEqualTo(-1L);
        assertThat(redis.get(familyKey)).as("不得覆盖已吊销族").isEqualTo(before);
    }

    // ---------- ⑥ ISSUE 存在性守卫 ----------

    @Test
    @DisplayName("⑥ 真机 ISSUE：族键已存在 → 返回 0（不覆盖），生产 store.issue 返回 false 且族仍是 REVOKED")
    void issueScriptDoesNotOverwriteExistingFamily() {
        String familyId = newFamily("issue");
        String familyKey = familyKey(familyId);
        FamilyRecord live = FamilyRecordJson.decode(redis.get(familyKey));
        redis.set(familyKey, revokedJson(live), io.lettuce.core.SetArgs.Builder.ex(
                ttlSecondsFrom(live.expiresAtMillis())));
        String before = redis.get(familyKey);

        Object result = redis.eval(RedisSessionStore.ISSUE_SCRIPT, io.lettuce.core.ScriptOutputType.INTEGER,
                new String[]{familyKey, SessionStore.REFRESH_KEY_PREFIX + jti("issue2")},
                FamilyRecordJson.encode(live), "600", String.valueOf(REFRESH_TTL_SECONDS), familyId);

        assertThat(((Number) result).longValue()).as("族键已存在 → EXISTS 守卫返回 0").isEqualTo(0L);
        assertThat(redis.get(familyKey)).isEqualTo(before);
        long now = System.currentTimeMillis();
        assertThat(store.issue(new FamilyRecord(familyId, 1001L, "CONSUMER", false, now,
                        now + REFRESH_TTL_SECONDS * 1000L, FamilyRecord.STATUS_ACTIVE, jti("issue3"), null, 0L,
                        Map.of(), Map.of()), jti("issue3"), REFRESH_TTL_SECONDS))
                .as("生产路径同样拒绝覆盖").isFalse();
        assertThat(redis.get(familyKey)).contains("\"status\":\"" + FamilyRecord.STATUS_REVOKED + "\"");
    }

    /** 真实 {@code StringRedisOps}：只实现本用例用到的 GET/EVAL（DB 已在连接串上固定为 14）。 */
    private static final class RealOps implements com.msz.common.redis.StringRedisOps {

        @Override
        public String get(String key) {
            return redis.get(key);
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            return redis.eval(script, io.lettuce.core.ScriptOutputType.INTEGER,
                    keys.toArray(new String[0]), args.toArray(new String[0]));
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
}
