package com.msz.profile.domain.support;

import com.msz.profile.domain.model.HabitRecomputeLease;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * {@link HabitRecomputeLease} 的<b>进程内兜底实现</b>：未配置 {@code PROFILE_REDIS_URI} 时使用。
 *
 * <p><b>语义对齐 Redis 同名形态</b>：</p>
 * <ul>
 *   <li>{@link #tryAcquire} 的「不存在才写入」用 {@link ConcurrentHashMap#putIfAbsent} 串行化，
 *       并发同键至多一次成功；TTL 惰性过期（读时判定，不需要后台线程）；</li>
 *   <li>{@link #release} <b>校验持有者</b>：{@code owner} 不一致返回 {@code false} 且不删除
 *       （R3：避免先到者收尾误删后到者的租约）。</li>
 * </ul>
 *
 * <p><b>部署口径（必须如实告知）</b>：进程内租约只在<b>单副本</b>时有「单实例执行」语义；多副本部署
 * 必须配置 Redis（{@code RedisHabitRecomputeLease}），否则各副本各持一份租约，会重复写入。这条
 * 限制由装配层以 WARN 记录，不静默当成多副本安全（design D7）。</p>
 *
 * <p>纯 Java、无 Spring / Lettuce 依赖（{@code domain/} 包边界）。</p>
 */
public final class InProcessHabitRecomputeLease implements HabitRecomputeLease {

    /** key → 租约条目（持有者 + 到期毫秒）。 */
    private final Map<String, Entry> leases = new ConcurrentHashMap<>();

    /** 当前时钟（毫秒）；单测可注入假时钟验证 TTL。 */
    private final LongSupplier clockMillis;

    public InProcessHabitRecomputeLease() {
        this(System::currentTimeMillis);
    }

    /**
     * @param clockMillis 当前时间（毫秒）来源（测试可注入，用于断言 TTL 过期后可重新获取）
     */
    public InProcessHabitRecomputeLease(LongSupplier clockMillis) {
        this.clockMillis = clockMillis == null ? System::currentTimeMillis : clockMillis;
    }

    @Override
    public boolean tryAcquire(String key, String owner, Duration ttl) {
        // 空白 key 必须拒绝：否则会写出一个别人永远不会查的租约（看起来加了锁，实际什么都没锁）
        if (key == null || key.isBlank() || owner == null || owner.isBlank()
                || ttl == null || ttl.isNegative() || ttl.isZero()) {
            throw new IllegalArgumentException("重算租约参数非法（key / owner 必填且非空白，TTL 必须为正）");
        }
        long expiresAt = clockMillis.getAsLong() + ttl.toMillis();
        Entry candidate = new Entry(owner, expiresAt);
        Entry existing = leases.putIfAbsent(key, candidate);
        if (existing == null) {
            return true;
        }
        if (existing.expiresAt() > clockMillis.getAsLong()) {
            return false;
        }
        // 已过期：CAS 换成自己的租约（并发时只有一个成功）
        return leases.replace(key, existing, candidate);
    }

    @Override
    public boolean release(String key, String owner) {
        if (key == null || owner == null) {
            return false;
        }
        Entry current = leases.get(key);
        if (current == null || !owner.equals(current.owner())) {
            return false;
        }
        return leases.remove(key, current);
    }

    /** 当前是否仍有持有者持有该键（测试断言「失败也释放租约」用）。 */
    public boolean isHeld(String key) {
        Entry current = leases.get(key);
        return current != null && current.expiresAt() > clockMillis.getAsLong();
    }

    /** 租约条目（持有者 + 到期毫秒）。 */
    private record Entry(String owner, long expiresAt) {
    }
}