package com.msz.common.idempotency;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;

import java.time.Instant;
import java.util.Objects;

/**
 * {@link IdempotencyStore} 的 Redis 实现：只依赖 {@link StringRedisOps} 操作抽象，不依赖任何业务 Mapper。
 *
 * <p>每个幂等键占两个 Redis 键，均为 SET NX + TTL，故并发同键只有一次抢占成功：</p>
 * <ul>
 *   <li>槽位键 {@code msz:idempotency:<key>}，值 {@code <epochSec>#<scene>}——存在即表示槽位已被抢占；</li>
 *   <li>结果键 {@code msz:idempotency:<key>:result}，值 {@code <code>#<epochSec>#<payload>}——首次写入生效。</li>
 * </ul>
 * <p>槽位键先落地、结果键后回填，重复请求按「结果键是否已存在」区分回放与等待。</p>
 */
public final class RedisIdempotencyStore implements IdempotencyStore {

    private static final String KEY_PREFIX = "msz:idempotency:";
    private static final String RESULT_SUFFIX = ":result";
    private static final String FIELD_SEPARATOR = "#";

    private final StringRedisOps redis;

    public RedisIdempotencyStore(StringRedisOps redis) {
        this.redis = Objects.requireNonNull(redis, "redis");
    }

    @Override
    public boolean claim(IdempotencyRecord record, long ttlSeconds) {
        requireTtl(ttlSeconds);
        String slot = epochSecondOf(record.createdAt()) + FIELD_SEPARATOR + record.bizScene();
        return Boolean.TRUE.equals(redis.setNx(slotKey(record.idempotencyKey()), slot, ttlSeconds));
    }

    @Override
    public void complete(IdempotencyRecord record, long ttlSeconds) {
        requireTtl(ttlSeconds);
        String payload = record.responsePayload() == null ? "" : record.responsePayload();
        String result = record.responseCode() + FIELD_SEPARATOR + epochSecondOf(record.createdAt())
                + FIELD_SEPARATOR + payload;
        redis.setNx(resultKey(record.idempotencyKey()), result, ttlSeconds);
    }

    @Override
    public IdempotencyRecord find(String idempotencyKey) {
        Objects.requireNonNull(idempotencyKey, "idempotencyKey");
        String slot = redis.get(slotKey(idempotencyKey));
        if (slot == null) {
            return null;
        }
        int slotSeparator = slot.indexOf(FIELD_SEPARATOR);
        if (slotSeparator <= 0) {
            throw corrupt("幂等槽位记录格式非法", idempotencyKey);
        }
        Instant claimedAt = epochSecondToInstant(slot.substring(0, slotSeparator), idempotencyKey);
        String scene = slot.substring(slotSeparator + 1);

        String result = redis.get(resultKey(idempotencyKey));
        if (result == null) {
            return new IdempotencyRecord(idempotencyKey, scene, ErrorCode.OK, "", claimedAt);
        }
        int codeEnd = result.indexOf(FIELD_SEPARATOR);
        int createdEnd = codeEnd < 0 ? -1 : result.indexOf(FIELD_SEPARATOR, codeEnd + 1);
        if (codeEnd <= 0 || createdEnd < 0) {
            throw corrupt("幂等结果记录格式非法", idempotencyKey);
        }
        int responseCode = parseInt(result.substring(0, codeEnd), idempotencyKey);
        Instant createdAt = epochSecondToInstant(result.substring(codeEnd + 1, createdEnd), idempotencyKey);
        String payload = result.substring(createdEnd + 1);
        return new IdempotencyRecord(idempotencyKey, scene, responseCode, payload, createdAt);
    }

    @Override
    public void release(String idempotencyKey) {
        Objects.requireNonNull(idempotencyKey, "idempotencyKey");
        redis.getDel(slotKey(idempotencyKey));
        redis.getDel(resultKey(idempotencyKey));
    }

    private static String slotKey(String idempotencyKey) {
        return KEY_PREFIX + idempotencyKey;
    }

    private static String resultKey(String idempotencyKey) {
        return KEY_PREFIX + idempotencyKey + RESULT_SUFFIX;
    }

    private static long epochSecondOf(Instant instant) {
        return instant == null ? Instant.now().getEpochSecond() : instant.getEpochSecond();
    }

    private static Instant epochSecondToInstant(String raw, String idempotencyKey) {
        try {
            return Instant.ofEpochSecond(Long.parseLong(raw));
        } catch (NumberFormatException e) {
            throw corrupt("幂等记录时间戳非法", idempotencyKey);
        }
    }

    private static int parseInt(String raw, String idempotencyKey) {
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException e) {
            throw corrupt("幂等结果记录格式非法", idempotencyKey);
        }
    }

    private static IdempotencyException corrupt(String message, String idempotencyKey) {
        return new IdempotencyException(ErrorCode.INTERNAL_ERROR, message + ": " + idempotencyKey);
    }

    private static void requireTtl(long ttlSeconds) {
        if (ttlSeconds <= 0) {
            throw new IllegalArgumentException("ttlSeconds must be positive: " + ttlSeconds);
        }
    }
}
