package com.msz.prod.support;

import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/**
 * {@link IdempotencyStore} 的内存测试替身：语义对齐 {@code RedisIdempotencyStore}
 * （槽位先占、结果只写一次、读回占位态），不依赖真实 Redis。
 *
 * <p>另记录每次 {@code claim}/{@code complete} 收到的 TTL，供「TTL = 24h」与
 * 「装配走 {@code prod.idempotency.ttl-seconds}」的断言使用。</p>
 */
public final class FakeIdempotencyStore implements IdempotencyStore {

    private final Map<String, IdempotencyRecord> records = new HashMap<>();

    private long lastClaimTtlSeconds = -1L;
    private long lastCompleteTtlSeconds = -1L;
    private int claimCalls;

    @Override
    public synchronized boolean claim(IdempotencyRecord record, long ttlSeconds) {
        claimCalls++;
        if (records.containsKey(record.idempotencyKey())) {
            return false;
        }
        records.put(record.idempotencyKey(),
                new IdempotencyRecord(record.idempotencyKey(), record.bizScene(), record.responseCode(),
                        "", Instant.now()));
        lastClaimTtlSeconds = ttlSeconds;
        return true;
    }

    @Override
    public synchronized void complete(IdempotencyRecord record, long ttlSeconds) {
        IdempotencyRecord current = records.get(record.idempotencyKey());
        if (current != null && !current.isPending()) {
            return;
        }
        records.put(record.idempotencyKey(), record);
        lastCompleteTtlSeconds = ttlSeconds;
    }

    @Override
    public synchronized IdempotencyRecord find(String idempotencyKey) {
        return records.get(idempotencyKey);
    }

    @Override
    public synchronized void release(String idempotencyKey) {
        records.remove(idempotencyKey);
    }

    public long lastClaimTtlSeconds() {
        return lastClaimTtlSeconds;
    }

    public long lastCompleteTtlSeconds() {
        return lastCompleteTtlSeconds;
    }

    public int claimCalls() {
        return claimCalls;
    }

    /**
     * 模拟「键已过 24h TTL」：把该槽位与结果一起移除，下次同键提交重新走首次执行段。
     *
     * @param idempotencyKey 已加业务前缀的完整槽位键
     */
    public synchronized void expire(String idempotencyKey) {
        records.remove(idempotencyKey);
    }
}