package com.msz.prod.support;

import com.msz.prod.infrastructure.evidence.EvidenceTailStore;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * {@link EvidenceTailStore} 的内存测试替身：语义与 {@code RedisEvidenceTailStore} 的 Lua 脚本一致
 * （键缺失只接受创世哈希、当前值必须等于期望值、成功才覆盖），不连真实 Redis。
 */
public final class FakeEvidenceTailStore implements EvidenceTailStore {

    private final String genesisHash;
    private final Map<String, String> tails = new HashMap<>();
    private final Map<String, String> advanceAfterRead = new HashMap<>();
    private final List<String> expectedTails = new ArrayList<>();
    private long lastTtlSeconds = -1L;

    public FakeEvidenceTailStore(String genesisHash) {
        this.genesisHash = genesisHash;
    }

    @Override
    public synchronized String read(String itemId) {
        String value = tails.get(itemId);
        String racing = advanceAfterRead.remove(itemId);
        if (racing != null) {
            tails.put(itemId, racing);
        }
        return value;
    }

    @Override
    public synchronized boolean append(String itemId, String expectedTail, String newTail, long ttlSeconds) {
        expectedTails.add(expectedTail);
        lastTtlSeconds = ttlSeconds;
        String current = tails.get(itemId);
        if (current == null) {
            if (!expectedTail.equals(genesisHash)) {
                return false;
            }
        } else if (!current.equals(expectedTail)) {
            return false;
        }
        tails.put(itemId, newTail);
        return true;
    }

    /** 依次记录的「期望前链」（首行应为创世哈希）。 */
    public synchronized List<String> expectedTails() {
        return List.copyOf(expectedTails);
    }

    public synchronized long lastTtlSeconds() {
        return lastTtlSeconds;
    }

    /** 直接改链尾，模拟并发推进或外部改写。 */
    public synchronized void forceValue(String itemId, String hash) {
        tails.put(itemId, hash);
    }

    /**
     * 模拟「读到链尾之后、写回之前被另一个写者推进」：本次 {@code read} 仍返回旧值，
     * 但读完后立即把链尾换成 {@code hash}，于是随后的 {@code append} 期望值必然过期。
     */
    public synchronized void advanceAfterNextRead(String itemId, String hash) {
        advanceAfterRead.put(itemId, hash);
    }
}