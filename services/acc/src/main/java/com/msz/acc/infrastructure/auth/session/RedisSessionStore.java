package com.msz.acc.infrastructure.auth.session;

import com.msz.acc.application.port.SessionStore;
import com.msz.common.redis.StringRedisOps;

import java.util.List;
import java.util.function.LongSupplier;
import java.util.function.UnaryOperator;

/**
 * {@link SessionStore} 的 Redis 实现（生产）：基于既有端口 {@link StringRedisOps}
 * （**扩展既有端口，不另造一套**——ACC 侧由 {@code AccLettuceStringRedisOps} 提供 Lettuce 实现）。
 *
 * <p><b>为什么在本类内联 Lua 常量</b>：会话键的写入必须原子（族记录与 refresh 映射要么同时生效、
 * 要么都不生效，否则产生无法整族吊销的孤儿凭据），而 {@link StringRedisOps} 的端口就是
 * {@code eval(script, keys, args)}——脚本常量因此与网关侧 {@code RedisLuaRateLimiter}、
 * 既有 {@code RedisHashTailStore} 同惯例放在使用它的类里。</p>
 *
 * <p><b>单次使用</b>：{@link #consume} 用「EXISTS + DEL」脚本，返回 1 表示**由本次调用删除**——
 * 并发下恰有一个调用拿到 1，这是 refresh 单次使用语义的唯一原子边界（spec「Refresh tokens are
 * single-use and rotate」）。</p>
 *
 * <p><b>fail-closed</b>：任何 Redis 异常（连接失败/超时/脚本错误）统一映射为
 * {@link SessionStoreUnavailableException}——调用方据此快速失败并**不签发任何 token**
 * （spec「Session store unavailable fails fast」，绝不静默降级为不可吊销的本地兜底）。</p>
 *
 * <p><b>TTL 语义</b>：族键/映射键 TTL 由绝对到期毫秒反算为秒（向上取整、下限 1 秒），使族续期与
 * refresh 剩余有效期严格一致；吊销名单键 TTL = 该短 token 剩余有效期
 * （网关契约 `SET revoked:jti:{jti} 1 PX <剩余 TTL>` 的等价写法）。族记录的 TTL **只由族到期时刻
 * 决定**（A1：短 token 的到期时刻进不了这个字段）。</p>
 *
 * <p><b>族记录的原子更新（B11）</b>：族记录是一整条 JSON，绑定短 token jti / 标记已吊销都是
 * 「读-改-写」。并发下朴素的 GET→改→SET 会丢更新（丢掉的 jti 会逃过整族吊销、丢掉的轮换标记会让
 * 重放被误判为「未知 token」），故两条路径都用 {@link #CAS_SET_SCRIPT} / {@link #ROTATE_SCRIPT}
 * 的 **Lua CAS + 有界重试**（与单次使用的 EXISTS+DEL 脚本同风格：判定与写入在同一次 EVAL 内完成）。
 * CAS 冲突重试耗尽时抛 {@link SessionStoreUnavailableException}（fail-closed：绝不静默丢掉绑定，
 * 调用方据此 503 并让客户端重试）。</p>
 *
 * <p><b>吊销不可逆（§10.1）</b>：{@code rotate} 与 {@code bindAccessJti} 在写入前判「族键当前值是否
 * 已吊销」，脚本内还有一道同判据的前置检查（{@code GET} 与 {@code EVAL} 之间的登出据此挡下），
 * 命中即返回 {@link RotateResult#REVOKED} / {@code false} 且**不写任何键**——绝不把陈旧快照里的
 * ACTIVE 写回去。</p>
 */
public final class RedisSessionStore implements SessionStore {

    /**
     * CAS 有界重试上限：每次冲突都会重读最新族记录后重算，实际冲突次数远小于该值；
     * 上限只是「绝不无限循环」的兜底（耗尽即 fail-closed）。
     */
    private static final int CAS_MAX_ATTEMPTS = 64;

    /**
     * 建族脚本：KEYS[1]=族键 KEYS[2]=refresh 键；ARGV[1]=族值 ARGV[2]=族 TTL 秒 ARGV[3]=refresh TTL 秒
     * ARGV[4]=familyId（refresh 映射的值）。两条 SET 在一个脚本内完成 → 原子，不产生孤儿凭据。
     *
     * <p>返回 1=已建族，0=族键已存在（D7 存在性守卫：拒绝覆盖，否则复用的 familyId 会把已吊销族
     * 重建为 ACTIVE）。</p>
     */
    static final String ISSUE_SCRIPT =
            "if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end;"
            + "redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]);"
            + "redis.call('SET', KEYS[2], ARGV[4], 'EX', ARGV[3]);"
            + "return 1";

    /**
     * 轮换脚本：KEYS[1]=族键 KEYS[2]=新 refresh 键 KEYS[3]=旧 refresh 键；
     * ARGV[1]=族值 ARGV[2]=族 TTL 秒 ARGV[3]=新 refresh TTL 秒 ARGV[4]=familyId
     * ARGV[5]=期望的族键旧值（CAS 快照）。族键缺失由 Java 侧先行返回 {@link RotateResult#ABSENT}
     * （M4：脚本不再保留「期望不存在」哨兵分支，避免误以为该路径被脚本覆盖）。
     *
     * <p><b>首行前置判吊销（§10.1）</b>：把族键当前值用 {@code cjson} 解码后判 {@code status}，
     * 已 REVOKED 即返回 {@code -1}（终态，调用方不再重试）。这一步必须与写入同处一次 EVAL——否则
     * 「GET 到快照」与「SET 写回」之间发生的登出会被陈旧快照覆盖，把族写回 ACTIVE 并续期 7 天。</p>
     *
     * <p>其后的 CAS 前置校验（B11）保证「读-改-写」不丢并发写入：族键在快照之后被别人改过就返回 0，
     * 由调用方重读、重算（并与最新记录的 accessJtis 合并）后重试。</p>
     */
    static final String ROTATE_SCRIPT =
            "local cur = redis.call('GET', KEYS[1]);"
            + "if cur ~= false and cjson.decode(cur).status == 'REVOKED' then return -1 end;"
            + "local expected = ARGV[5];"
            + "if cur == false then return 0 end;"
            + "if cur ~= expected then return 0 end;"
            + "redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]);"
            + "redis.call('DEL', KEYS[3]);"
            + "redis.call('SET', KEYS[2], ARGV[4], 'EX', ARGV[3]);"
            + "return 1";

    /** 单次使用脚本：KEYS[1]=refresh 键。返回 1=本次消费成功，0=已被消费/不存在/已过期。 */
    static final String CONSUME_SCRIPT =
            "if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end;"
            + "redis.call('DEL', KEYS[1]);"
            + "return 1";

    /**
     * 族记录「比较并写入」脚本（B11 原子读-改-写）：KEYS[1]=族键；
     * ARGV[1]=期望的族键旧值（CAS 快照）ARGV[2]=新值 ARGV[3]=TTL 秒。
     * 返回 1=写入成功，0=键值已被并发修改（调用方重读重算），-1=族键当前值已吊销（终态，不再重试）。
     * 键不存在时 GET 返回 false → 返回 0（调用方重读后发现族已消失，直接返回）。
     *
     * <p>-1 分支的意义同 {@link #ROTATE_SCRIPT}：CAS 快照是 ACTIVE、写入前一刻被登出时，
     * 若脚本不做前置判，这一写就会把 REVOKED 覆盖回 ACTIVE。</p>
     */
    static final String CAS_SET_SCRIPT =
            "local cur = redis.call('GET', KEYS[1]);"
            + "if cur == false then return 0 end;"
            + "if cjson.decode(cur).status == 'REVOKED' then return -1 end;"
            + "if cur ~= ARGV[1] then return 0 end;"
            + "redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]);"
            + "return 1";

    /**
     * 整族吊销脚本（D6）：KEYS[1]=族键；ARGV[1]=CAS 期望值（当前族键串）ARGV[2]=nowMillis
     * ARGV[3]=请求携带的 jti（空串表示无）ARGV[4]=其剩余秒数 ARGV[5]=新的族值（REVOKED）ARGV[6]=族 TTL 秒
     * ARGV[7]=吊销名单键前缀（{@link SessionStore#REVOKED_KEY_PREFIX}——键名由端口单一定义，脚本不硬编码）
     * ARGV[8]=名单占位值（{@link SessionStore#REVOKED_VALUE}，同样不硬编码）。
     *
     * <p><b>参数兜底（M1）</b>：TTL 一律经 {@code tonumber(...) or 1} 与 {@code ttl or 1} 归一——Lua 里
     * nil 与数字比较会抛错，而 Redis **不回滚**已执行的写命令，会在「名单已部分写入、族仍 ACTIVE」处
     * 留下半写状态。</p>
     *
     * <p>一次 EVAL 内完成「CAS 校验 → cjson 解码当前族记录 → 逐条写 {@code revoked:jti:*} → 写 REVOKED
     * 族记录」：名单与状态翻转同处一个原子区，故「吊销已开始、名单尚未写入」期间被绑定的短 token
     * 要么在 {@code cur} 里被一并写入名单，要么在状态翻转后被 {@code bindAccessJti} 拒绝（审计 T1）。</p>
     *
     * <p>返回 1=本次翻转 ACTIVE→REVOKED；-1=族本就 REVOKED（仅补写名单，幂等）；0=族不存在或 CAS 冲突
     * （调用方重读重算）。</p>
     *
     * <p>名单键 = {@code ARGV[7] .. jti}（前缀由端口常量传入，键名仍是网关契约的 {@code revoked:jti:*}）；
     * 该拼写在 Redis Cluster 下会跨槽，故本存储只适用单实例/主从部署（与 refresh/族键同槽设计一致）。</p>
     */
    static final String REVOKE_ALL_SCRIPT =
            "local cur = redis.call('GET', KEYS[1]);"
            + "if cur == false then return 0 end;"
            + "if cur ~= ARGV[1] then return 0 end;"
            + "local rec = cjson.decode(cur);"
            + "local now = tonumber(ARGV[2]);"
            + "local function mark(jti, ttl)"
            + "  ttl = ttl or 1;"
            + "  if ttl < 1 then ttl = 1 end;"
            + "  redis.call('SET', ARGV[7] .. jti, ARGV[8], 'EX', string.format('%d', ttl));"
            + "end;"
            + "for k, v in pairs(rec) do"
            + "  local jti = string.match(k, '^access%.(.+)$');"
            + "  if jti then"
            + "    local expiry = tonumber(v);"
            + "    if expiry and expiry > now then"
            + "      mark(jti, math.ceil((expiry - now) / 1000));"
            + "    end;"
            + "  end;"
            + "end;"
            + "if ARGV[3] ~= '' then mark(ARGV[3], tonumber(ARGV[4]) or 1) end;"
            + "local already = (rec.status == 'REVOKED');"
            + "redis.call('SET', KEYS[1], ARGV[5], 'EX', ARGV[6]);"
            + "if already then return -1 end;"
            + "return 1";

    /** 吊销名单写脚本（网关共享契约）：KEYS[1]=revoked:jti:{jti}；ARGV[1]=占位值 ARGV[2]=TTL 秒。 */
    static final String REVOKE_SCRIPT =
            "redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]);"
            + "return 1";

    private final StringRedisOps ops;
    private final LongSupplier clockMillis;

    public RedisSessionStore(StringRedisOps ops, LongSupplier clockMillis) {
        this.ops = ops;
        this.clockMillis = clockMillis;
    }

    @Override
    public boolean issue(FamilyRecord family, String refreshJti, long refreshTtlSeconds) {
        Object result = call(ISSUE_SCRIPT, List.of(familyKey(family.familyId()), refreshKey(refreshJti)),
                List.of(FamilyRecordJson.encode(family), String.valueOf(ttlSeconds(family.expiresAtMillis())),
                        String.valueOf(refreshTtlSeconds), family.familyId()));
        return written(result);
    }

    @Override
    public FamilyRecord find(String familyId) {
        String json = callGet(familyKey(familyId));
        return json == null ? null : FamilyRecordJson.decode(json);
    }

    @Override
    public RotateResult rotate(FamilyRecord family, String newRefreshJti, long refreshTtlSeconds,
                               String consumedJti) {
        String key = familyKey(family.familyId());
        for (int attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
            String current = callGet(key);
            // D7：族记录已不存在（到期/被清理）→ 放弃写入，绝不用调用方快照复活族
            if (current == null) {
                return RotateResult.ABSENT;
            }
            FamilyRecord latest = FamilyRecordJson.decode(current);
            // §10.1：吊销判定（快照与存储最新值任一为 REVOKED 即拒绝，不写任何键）
            if (family.revoked() || latest.revoked()) {
                return RotateResult.REVOKED;
            }
            // B11：调用方可能拿着「消费旧 refresh 时的族快照」写回——先合并快照之后被并发绑定的 jti
            FamilyRecord toWrite = family.mergedWithAccessJtisOf(latest, clockMillis.getAsLong());
            Object result = call(ROTATE_SCRIPT,
                    List.of(key, refreshKey(newRefreshJti), refreshKey(consumedJti)),
                    List.of(FamilyRecordJson.encode(toWrite), String.valueOf(ttlSeconds(toWrite.expiresAtMillis())),
                            String.valueOf(refreshTtlSeconds), family.familyId(), current));
            if (written(result)) {
                return RotateResult.COMMITTED;
            }
            if (refusedRevoked(result)) {
                // 脚本前置判命中：GET 与 EVAL 之间发生了登出 → 终态，不再重试、不空转
                return RotateResult.REVOKED;
            }
        }
        throw casConflictExhausted("轮换", family.familyId());
    }

    @Override
    public boolean consume(String refreshJti) {
        Object result = call(CONSUME_SCRIPT, List.of(refreshKey(refreshJti)), List.of());
        return result instanceof Number n && n.longValue() == 1L;
    }

    @Override
    public void markRevoked(String familyId) {
        updateFamily(familyId, family -> new FamilyRecord(family.familyId(), family.accountId(), family.role(),
                family.mfa(), family.createdAtMillis(), family.expiresAtMillis(), FamilyRecord.STATUS_REVOKED,
                family.currentJti(), family.previousJti(), family.previousValidUntilMillis(),
                family.rotatedJtis(), family.accessJtis()), false);
    }

    @Override
    public boolean bindAccessJti(String familyId, String accessJti, long expiresAtMillis) {
        return updateFamily(familyId, family -> family.pruned(clockMillis.getAsLong())
                .withAccessJti(accessJti, expiresAtMillis), true);
    }

    /**
     * 族记录的原子「读-改-写」（B11）：CAS 快照 + Lua 内比较写入，冲突则重读重算。
     *
     * <p>族键不存在（已到期/被清理）时直接返回 false——与 {@link #find} 返回 null 的既有语义一致，
     * 不会凭空重建族记录。</p>
     *
     * @param refuseIfRevoked true = 族键当前值已吊销时不写并返回 false（绑定短 token jti 用）；
     *                        false = 照常写入（{@code markRevoked} 用，已是吊销态即视为达成）
     * @return true = 写入完成（或已是目标吊销态）；false = 族不存在或已被吊销而拒绝写入
     */
    private boolean updateFamily(String familyId, UnaryOperator<FamilyRecord> mutation, boolean refuseIfRevoked) {
        String key = familyKey(familyId);
        for (int attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
            String current = callGet(key);
            if (current == null) {
                return false;
            }
            FamilyRecord live = FamilyRecordJson.decode(current);
            // §10.1：吊销族上不写任何东西（吊销不可逆；脚本内的同判据只是 GET→EVAL 之间的兜底）
            if (refuseIfRevoked && live.revoked()) {
                return false;
            }
            FamilyRecord updated = mutation.apply(live);
            // A1：TTL 取**更新后**记录的族到期时刻（不得再用更新前的值，否则污染会继续传播）
            Object result = call(CAS_SET_SCRIPT, List.of(key), List.of(current, FamilyRecordJson.encode(updated),
                    String.valueOf(ttlSeconds(updated.expiresAtMillis()))));
            if (written(result)) {
                return true;
            }
            if (refusedRevoked(result)) {
                // 脚本前置判命中：GET 与 EVAL 之间族被登出 → 不是冲突，是终态
                return !refuseIfRevoked;
            }
        }
        throw casConflictExhausted("族记录更新", familyId);
    }

    /** 脚本返回 -1 表示「族键当前值已吊销」（终态哨兵，见 {@link #ROTATE_SCRIPT}/{@link #CAS_SET_SCRIPT}）。 */
    private static boolean refusedRevoked(Object result) {
        return result instanceof Number n && n.longValue() == -1L;
    }

    private static boolean written(Object result) {
        return result instanceof Number n && n.longValue() == 1L;
    }

    private static SessionStoreUnavailableException casConflictExhausted(String action, String familyId) {
        return new SessionStoreUnavailableException(action + "并发冲突：CAS 重试 " + CAS_MAX_ATTEMPTS
                + " 次仍未写入（familyId=" + familyId + "）——按 fail-closed 处置，绝不静默丢弃会话状态");
    }

    @Override
    public RevocationOutcome revokeAll(String familyId, String requestAccessJti,
                                       long requestAccessRemainingSeconds) {
        String key = familyKey(familyId);
        for (int attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
            String current = callGet(key);
            if (current == null) {
                return RevocationOutcome.absent();
            }
            FamilyRecord live = FamilyRecordJson.decode(current);
            long now = clockMillis.getAsLong();
            // 与脚本内写入的集合保持一致（脚本同样按 expiry > now 过滤），只用于审计条数
            List<AccessJti> jtis = RefreshTokenStore.liveAccessJtis(live, requestAccessJti,
                    requestAccessRemainingSeconds, now);
            FamilyRecord revoked = new FamilyRecord(live.familyId(), live.accountId(), live.role(), live.mfa(),
                    live.createdAtMillis(), live.expiresAtMillis(), FamilyRecord.STATUS_REVOKED,
                    live.currentJti(), live.previousJti(), live.previousValidUntilMillis(),
                    live.rotatedJtis(), live.accessJtis());
            Object result = call(REVOKE_ALL_SCRIPT, List.of(key), List.of(current, String.valueOf(now),
                    requestAccessJti == null ? "" : requestAccessJti,
                    String.valueOf(Math.max(requestAccessRemainingSeconds, 1L)),
                    FamilyRecordJson.encode(revoked), String.valueOf(ttlSeconds(revoked.expiresAtMillis())),
                    REVOKED_KEY_PREFIX, REVOKED_VALUE));
            if (result instanceof Number n) {
                if (n.longValue() == 1L) {
                    return new RevocationOutcome(true, true, jtis.size());
                }
                if (n.longValue() == -1L) {
                    // 本就 REVOKED：本次只补写名单（幂等），登出语义据此返回 revoked=false
                    return new RevocationOutcome(true, false, jtis.size());
                }
            }
            // 0：族在 GET 与 EVAL 之间消失，或 CAS 冲突 → 重读重算
        }
        throw casConflictExhausted("整族吊销", familyId);
    }

    @Override
    public void revoke(List<AccessJti> accessJtis) {
        for (AccessJti jti : accessJtis) {
            call(REVOKE_SCRIPT, List.of(REVOKED_KEY_PREFIX + jti.jti()),
                    List.of(REVOKED_VALUE, String.valueOf(Math.max(jti.remainingSeconds(), 1L))));
        }
    }

    @Override
    public void ping() {
        // 读一个必然不存在的键：连通即返回 null，异常即 fail-closed
        callGet(FAMILY_KEY_PREFIX + "ping-probe");
    }

    /** 绝对到期毫秒 → Redis 秒 TTL（向上取整、下限 1 秒；已过期给 1 秒使其自然消失）。 */
    private long ttlSeconds(long expiresAtMillis) {
        long remainingMillis = expiresAtMillis - clockMillis.getAsLong();
        if (remainingMillis <= 0) {
            return 1L;
        }
        return Math.max(1L, (remainingMillis + 999L) / 1000L);
    }

    private String callGet(String key) {
        try {
            return ops.get(key);
        } catch (RuntimeException e) {
            throw new SessionStoreUnavailableException("会话存储不可用（GET " + key + "）", e);
        }
    }

    private Object call(String script, List<String> keys, List<String> args) {
        try {
            return ops.eval(script, keys, args);
        } catch (RuntimeException e) {
            throw new SessionStoreUnavailableException("会话存储不可用（EVAL " + keys + "）", e);
        }
    }

    private static String familyKey(String familyId) {
        return FAMILY_KEY_PREFIX + familyId;
    }

    private static String refreshKey(String jti) {
        return REFRESH_KEY_PREFIX + jti;
    }
}
