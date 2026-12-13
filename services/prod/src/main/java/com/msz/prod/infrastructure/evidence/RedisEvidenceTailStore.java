package com.msz.prod.infrastructure.evidence;

import com.msz.common.redis.StringRedisOps;

import java.util.List;
import java.util.Objects;

/**
 * 存证链尾的 Redis 适配（design §2.4 / 变更设计 D5）：键 {@code prod:evidence:tail:{itemId}}。
 *
 * <p><b>只用 {@code evalInteger} 的原因</b>：{@code StringRedisOps} 的原语是六原语 +
 * {@code set(key, value, ttlSeconds)}（design D10），覆盖写有了、但<b>没有「比较后写」</b>；链尾又是
 * 「每行覆盖」的单写点，因此「比较当前链尾 → 覆盖 → 刷新 TTL」必须合成一次原子操作。脚本
 * {@code return 1} / {@code return 0} 是整数回复，必须走 {@code evalInteger}（P-62：{@code eval} 的
 * {@code VALUE} 解码在真实 Redis 上会抛 {@code ValueOutput does not support set(long)}）。Lua 脚本语义：</p>
 * <ol>
 *   <li>{@code GET} 链尾；键缺失时只接受「期望值是创世哈希」（否则返回 0，拒绝在陌生状态上接链）；</li>
 *   <li>当前值 ≠ 期望值 → 返回 0（并发已被别人推进，调用方回滚重试）；</li>
 *   <li>否则 {@code SET 新哈希 EX ttl} 并返回 1。</li>
 * </ol>
 *
 * <p>脚本入参固定为 {@code ARGV[1]=expectedTail, ARGV[2]=newTail, ARGV[3]=ttlSeconds,
 * ARGV[4]=genesisHash}；只操作一个 key，符合 Redis Cluster 的单槽约束。</p>
 */
public final class RedisEvidenceTailStore implements EvidenceTailStore {

    /** 链尾键前缀：与 design §2.4 的 {@code prod:evidence:tail:{itemId}} 逐字一致。 */
    public static final String KEY_PREFIX = "prod:evidence:tail:";

    /** 比较并写的 Lua 脚本（单一 key，返回 1 成功 / 0 冲突）。 */
    public static final String APPEND_SCRIPT = """
            local current = redis.call('GET', KEYS[1])
            if current == false then
              if ARGV[1] ~= ARGV[4] then
                return 0
              end
              current = ARGV[1]
            end
            if current ~= ARGV[1] then
              return 0
            end
            redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
            return 1
            """;

    private static final String SUCCESS = "1";

    private final StringRedisOps redis;
    private final String genesisHash;

    /**
     * @param redis       Redis 原语抽象（六原语 + {@code set}，design D10）
     * @param genesisHash 创世哈希（由 {@code HashChainService.genesisHash()} 传入，本类不自行计算，
     *                    保证「起链基准」只有一个来源）
     */
    public RedisEvidenceTailStore(StringRedisOps redis, String genesisHash) {
        this.redis = Objects.requireNonNull(redis, "redis");
        this.genesisHash = Objects.requireNonNull(genesisHash, "genesisHash");
    }

    @Override
    public String read(String itemId) {
        return redis.get(keyOf(itemId));
    }

    @Override
    public boolean append(String itemId, String expectedTail, String newTail, long ttlSeconds) {
        if (ttlSeconds <= 0) {
            throw new IllegalArgumentException("链尾 TTL 必须为正数: " + ttlSeconds);
        }
        String expected = Objects.requireNonNull(expectedTail, "expectedTail");
        String next = Objects.requireNonNull(newTail, "newTail");
        Object result = redis.evalInteger(APPEND_SCRIPT, List.of(keyOf(itemId)),
                List.of(expected, next, String.valueOf(ttlSeconds), genesisHash));
        return isSuccess(result);
    }

    private static String keyOf(String itemId) {
        if (itemId == null || itemId.isBlank()) {
            throw new IllegalArgumentException("存证链尾键缺少 itemId");
        }
        return KEY_PREFIX + itemId;
    }

    private static boolean isSuccess(Object result) {
        if (result instanceof Number number) {
            return number.longValue() == 1L;
        }
        return result != null && SUCCESS.equals(result.toString());
    }
}