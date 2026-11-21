package com.msz.acc.application.port;

import com.msz.acc.infrastructure.auth.session.AccessJti;
import com.msz.acc.infrastructure.auth.session.FamilyRecord;
import com.msz.acc.infrastructure.auth.session.RotateResult;

import java.util.List;

/**
 * 会话存储端口（design D2/D3/D8）：会话族 + refresh 映射 + 网关共享的吊销名单写入。
 *
 * <p>键与 TTL 契约（**跨服务契约，不得单方变更**）：</p>
 * <ul>
 *   <li>{@code acc:session:{familyId}} → 族记录（扁平 JSON）：TTL = 族剩余有效期（≤ refresh 有效期 7 天），
 *       每次轮换续期</li>
 *   <li>{@code acc:refresh:{jti}} → familyId：TTL = 该 refresh 剩余有效期（**不得超过其有效期**）</li>
 *   <li>{@code revoked:jti:{jti}} → {@code 1}：**网关读取的吊销名单**（契约沿用
 *       `implement-gateway-service` D3），TTL = 该短 token 剩余有效期</li>
 * </ul>
 *
 * <p><b>fail-closed</b>：存储不可用时实现必须抛 {@link SessionStoreUnavailableException}，调用方据此
 * 快速失败——绝不降级为「无法吊销」的本地兜底（proposal「BREAKING」、spec「Session store unavailable
 * fails fast」）。实现落 {@code infrastructure.auth.session}（{@code InMemorySessionStore} 测试/演练兜底、
 * {@code RedisSessionStore} 生产），二者通过同一套端口契约测试。</p>
 */
public interface SessionStore {

    /** 会话族键前缀。 */
    String FAMILY_KEY_PREFIX = "acc:session:";

    /** refresh 映射键前缀。 */
    String REFRESH_KEY_PREFIX = "acc:refresh:";

    /** 网关共享的吊销名单键前缀（契约键）。 */
    String REVOKED_KEY_PREFIX = "revoked:jti:";

    /** 吊销名单占位值（网关只判存在性）。 */
    String REVOKED_VALUE = "1";

    /**
     * 建族（登录）：写族记录并在**同一原子操作**内写入 {@code acc:refresh:{jti}} → familyId 映射。
     * 二者必须同时生效，否则会出现「有 refresh 但无族」的孤儿凭据（无法整族吊销）。
     *
     * <p><b>存在性守卫（D7）</b>：族键已存在时**不得覆盖**——否则一个被复用的 familyId 会把
     * 已吊销的族重建为 ACTIVE，等于静默撤销吊销。</p>
     *
     * @return true = 已建族；false = 族键已存在（拒绝覆盖，fail-closed）
     */
    boolean issue(FamilyRecord family, String refreshJti, long refreshTtlSeconds);

    /** 读族记录；不存在返回 null。 */
    FamilyRecord find(String familyId);

    /**
     * 轮换：消费旧 refresh 映射 + 写新映射 + 覆盖族记录并续期（宽限/已轮换标记由调用方算好）。
     *
     * <p><b>吊销优先</b>：入参族记录可能是「消费旧 refresh 时读到的**陈旧快照**」——吊销判定因此
     * 必须落在实现的原子区内（内存实现持族锁、Redis 实现由 CAS 脚本前置判 {@code status}），
     * 而非信任调用方手里的快照。族已吊销时 {@link RotateResult#REVOKED} 且**不产生任何写入**。</p>
     *
     * @return {@link RotateResult#COMMITTED} 已提交；{@link RotateResult#REVOKED} 族已吊销（终态，未写入）；
     *         {@link RotateResult#ABSENT} 族记录已不存在（到期/被清理，同样未写入——不得用调用方快照复活族，
     *         调用方与 REVOKED 同口径拒绝签发）
     */
    RotateResult rotate(FamilyRecord family, String newRefreshJti, long refreshTtlSeconds, String consumedJti);

    /**
     * 原子消费 refresh 映射（单次使用，spec「Refresh tokens are single-use and rotate」）。
     *
     * @return true = 本次调用消费成功（并发下恰一个调用能拿到 true）；false = 键不存在/已被消费
     */
    boolean consume(String refreshJti);

    /**
     * 整族吊销（**唯一吊销入口**，D6）：在实现自己的原子区内取**当前**族记录的 {@code accessJtis}
     * （加上请求方携带的那一条），逐条写 {@code revoked:jti:{jti}}（TTL = 该 token 剩余有效期，秒 ≥1）
     * 并翻转 {@code status = REVOKED}。
     *
     * <p>名单与状态必须同时生效：分两步时中间必然有窗口，窗口内被绑定进该族的短 token 会永远进不了
     * 网关读取的吊销名单，因而继续放行最长 15 分钟（审计 T1）。</p>
     *
     * @param familyId                       会话族 ID
     * @param requestAccessJti               当前请求携带的短 token jti（无则 null）
     * @param requestAccessRemainingSeconds  该短 token 剩余秒数（≤0 按 1 秒写）
     * @return 区分「族不存在」与「本次实际翻转」，供调用方保持登出幂等语义
     */
    RevocationOutcome revokeAll(String familyId, String requestAccessJti, long requestAccessRemainingSeconds);

    /**
     * 标记族已吊销（记录保留至到期，使重放被识别为「已吊销族」而非「未知 token」）。
     *
     * <p><b>只翻转状态、不写吊销名单</b>：生产路径一律走 {@link #revokeAll}；本方法保留给状态语义
     * 测试与兼容调用，**不得**用它替代整族吊销（那会漏写名单）。</p>
     *
     * @deprecated 绕开「名单与状态同区」约定，改用 {@link #revokeAll(String, String, long)}
     */
    @Deprecated
    void markRevoked(String familyId);

    /**
     * 把一条**已签发短 token** 的 jti 归属到会话族（整族吊销时按此逐条写 `revoked:jti:{jti}`，
     * spec「revoke every access token of the family including unexpired ones」）。
     *
     * <p>调用时机在「签发前」：绑定失败即不签发，避免出现族不知道的短 token（无法吊销）。</p>
     *
     * @param expiresAtMillis 该短 token 的到期时刻（epoch 毫秒）
     * @return true = 已写入族记录；false = 族不存在或**已吊销**——调用方必须据此不签发该 token
     *         （吊销族签出的短 token 永远不会进网关读取的 {@code revoked:jti:{jti}} 名单，
     *         在剩余有效期内一直可放行）
     */
    boolean bindAccessJti(String familyId, String accessJti, long expiresAtMillis);

    /**
     * 写网关共享吊销名单：逐条 {@code revoked:jti:{jti}} 占位值 + 剩余有效期 TTL（秒，≥1）。
     *
     * <p><b>仅族缺失兜底</b>（无可翻转的族记录，如到期/被淘汰后仍要吊销请求自带的 jti）；
     * 族记录存在时一律走 {@link #revokeAll}——名单与状态必须同区落地。</p>
     */
    void revoke(List<AccessJti> accessJtis);

    /** 健康检查：存储不可用即抛 {@link SessionStoreUnavailableException}（请求期 fail-closed 判据）。 */
    void ping();

    /**
     * 整族吊销结果（{@link #revokeAll} 的返回值）。
     *
     * @param familyFound 族记录是否存在（false = 已到期/被清理，调用方只能吊销请求自带的那一条）
     * @param revokedNow  本次是否真的把族从 ACTIVE 翻转为 REVOKED（false = 本就已吊销 → 登出幂等 false）
     * @param revokedJtis 本次写入吊销名单的短 token 条数（审计日志用）
     */
    record RevocationOutcome(boolean familyFound, boolean revokedNow, int revokedJtis) {

        /** 族不存在：未写任何吊销名单。 */
        public static RevocationOutcome absent() {
            return new RevocationOutcome(false, false, 0);
        }
    }
}
