package com.msz.profile.domain.model;

import java.time.Duration;

/**
 * 重算任务租约端口（design D7 / Risks：多副本只跑一个、重叠时后到者跳过）。
 *
 * <p><b>键维度</b>：账户 + 日期（{@code HabitRecomputeLeaseKey}）——同一账户同一天只允许一个执行者，
 * 每日增量与每周全量在同一天重叠时后到者拿不到租约直接跳过。</p>
 *
 * <p><b>契约（两条实现都必须满足）</b>：</p>
 * <ol>
 *   <li>获取是原子的「不存在才写入 + TTL」（Redis {@code SET key owner NX EX ttl}）；</li>
 *   <li>释放必须<b>校验持有者</b>：只有 {@code owner} 与当前持有者一致才删除，不无条件 {@code DEL}
 *       ——否则先到者过期后，先到者的收尾会误删后到者的租约（R3）。</li>
 * </ol>
 *
 * <p><b>为什么契约在 domain</b>：07 号 §4.2 依赖倒置——租约是「单实例执行」这条领域不变量，
 * 契约写在 domain，由 {@code infrastructure/client/RedisHabitRecomputeLease}（Redis 实现）与
 * {@code domain/support/InProcessHabitRecomputeLease}（无 Redis 的进程内兜底）实现并注入。
 * 本接口只依赖 JDK。</p>
 */
public interface HabitRecomputeLease {

    /**
     * 尝试获取租约（原子 {@code SETNX} + TTL）。
     *
     * @param key        租约键（{@code profile:habit:recompute:{accountId}:{yyyyMMdd}}）
     * @param owner      持有者标识（实例 + 本次执行的非重复后缀）
     * @param ttl        租约有效期（到期自动释放，避免实例崩溃后永久占用）
     * @return 获取成功 {@code true}；已被别人持有 {@code false}
     */
    boolean tryAcquire(String key, String owner, Duration ttl);

    /**
     * 释放租约（<b>校验持有者</b>：{@code owner} 不匹配时不删除，返回 {@code false}）。
     *
     * @param key   租约键
     * @param owner 获取时登记的持有者标识
     * @return 本次是否真的删除了租约
     */
    boolean release(String key, String owner);
}