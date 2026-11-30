package com.msz.trade.testsupport;

import com.msz.trade.application.order.OrderIdempotencyGuard;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 下单幂等第 1 层替身（不连 Redis）：内存 Set 模拟 {@code SET NX}。
 *
 * <p>{@code failOpen=true} 模拟「Redis 不可用」——生产实现此时会记 WARN 并返回 {@code true}，
 * 用于验证「双层幂等的第 2 层 {@code uk_idem} 仍能挡住同键重放」。</p>
 */
public final class FakeOrderIdempotencyGuard implements OrderIdempotencyGuard {

    private final Set<String> claimed = ConcurrentHashMap.newKeySet();

    private final boolean failOpen;

    /** 严格模式：同键第二次起返回 false（Redis 可用）。 */
    public FakeOrderIdempotencyGuard() {
        this(false);
    }

    /**
     * @param failOpen {@code true} = 模拟 Redis 不可用（一律放行，交给 DB 唯一键）
     */
    public FakeOrderIdempotencyGuard(boolean failOpen) {
        this.failOpen = failOpen;
    }

    @Override
    public boolean tryClaim(long buyerId, String idemKey) {
        if (failOpen) {
            return true;
        }
        return claimed.add(buyerId + ":" + idemKey);
    }

    @Override
    public void release(long buyerId, String idemKey) {
        claimed.remove(buyerId + ":" + idemKey);
    }

    /** 已被占用的键数（断言槽位释放/保留用）。 */
    public int claimedCount() {
        return claimed.size();
    }
}