package com.msz.profile.infrastructure.client;

import com.msz.common.redis.StringRedisOps;
import com.msz.profile.domain.model.HabitRecomputeLease;
import java.time.Duration;
import java.util.List;

/**
 * {@link HabitRecomputeLease} 的 Redis 实现（任务 3.3；design D7：{@code SETNX} 租约保证多副本只跑一个）。
 *
 * <p><b>复用既有工具，不新增 Redis 依赖</b>：底层是 {@code _common} 的
 * {@link StringRedisOps}（本服务由 {@code config/ProfileHabitConfiguration} 用
 * {@code com.msz.common.redis.lettuce.LettuceStringRedisOps} 装配；profile 的 pom 早已依赖
 * {@code lettuce-core}，本次不新增任何依赖）。</p>
 *
 * <p><b>两条命令口径</b>：</p>
 * <ul>
 *   <li>获取：{@code SET key owner NX EX ttl}（{@link StringRedisOps#setNx}）——原子「不存在才写入 + TTL」，
 *       TTL 保证实例崩溃后租约自动过期，不会永久占住某账户某天；</li>
 *   <li>释放：Lua {@code if redis.call('GET', KEYS[1]) == ARGV[1] then return DEL(KEYS[1])} else 0}——
 *       <b>校验持有者</b>后删除，绝不无条件 {@code DEL}（R3：先到者过期后收尾时不会误删后到者的租约）。
 *       Lua 在 Redis 内单线程原子执行，不存在 GET→DEL 之间的竞态。</li>
 * </ul>
 *
 * <p><b>为什么落 {@code infrastructure/client}</b>：它是出向依赖（Redis）的适配器，07 号 §2.6 的
 * 「出站适配」；本变更的写域只开放 {@code infrastructure/client}，故不另开 {@code infrastructure/redis}，
 * 以免与其它组的新增目录相撞。</p>
 */
public class RedisHabitRecomputeLease implements HabitRecomputeLease {

    /** 校验持有者后删除的 Lua 脚本（返回 1 = 删除成功，0 = 不是自己的租约）。 */
    static final String RELEASE_SCRIPT =
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

    private final StringRedisOps ops;

    /**
     * @param ops 既有 Redis 字符串端口（{@code _common} 的 {@link StringRedisOps}）
     */
    public RedisHabitRecomputeLease(StringRedisOps ops) {
        if (ops == null) {
            throw new IllegalArgumentException("Redis 租约缺少 StringRedisOps");
        }
        this.ops = ops;
    }

    @Override
    public boolean tryAcquire(String key, String owner, Duration ttl) {
        if (key == null || key.isBlank() || owner == null || owner.isBlank()) {
            throw new IllegalArgumentException("重算租约参数非法（key / owner 必填）");
        }
        if (ttl == null || ttl.isNegative() || ttl.isZero()) {
            throw new IllegalArgumentException("重算租约 TTL 必须为正");
        }
        // SET NX EX：ttl 向上取整到秒（不足 1 秒按 1 秒，避免 EX 0 直接生效为「无 TTL」）
        long ttlSeconds = Math.max(1L, (ttl.toMillis() + 999L) / 1000L);
        return Boolean.TRUE.equals(ops.setNx(key, owner, ttlSeconds));
    }

    @Override
    public boolean release(String key, String owner) {
        if (key == null || key.isBlank() || owner == null || owner.isBlank()) {
            return false;
        }
        Object result = ops.eval(RELEASE_SCRIPT, List.of(key), List.of(owner));
        if (result instanceof Number number) {
            return number.longValue() > 0L;
        }
        return "1".equals(String.valueOf(result));
    }
}