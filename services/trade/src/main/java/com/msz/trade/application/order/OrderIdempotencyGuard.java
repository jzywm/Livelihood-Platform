package com.msz.trade.application.order;

/**
 * 下单幂等的第 1 层（Ruling 3 / design D4）：Redis 槽位抢占。
 *
 * <p><b>为什么要接口</b>：实现在 {@code infrastructure/idempotency/RedisOrderIdempotencyGuard}
 * （application 不得 import infrastructure，G-05）；测试注入内存替身即可不依赖 Redis。
 * 命名不以 {@code Port} 结尾，理由同 {@link OrderMonthLocator}。</p>
 *
 * <p><b>失败语义 = fail-open</b>：Redis 不可用<b>不得</b>让下单 500 —— 实现必须记 WARN 并返回
 * {@code true}（视为抢占成功），由第 2 层 {@code uk_idem(buyer_id, idem_key)} 兜底幂等
 * （Ruling 3 原文「降级为只靠 uk_idem，fail-open 幂等、fail-closed 商品读」）。</p>
 */
public interface OrderIdempotencyGuard {

    /**
     * 抢占「该买家 + 该幂等键」的槽位（SET NX + TTL）。
     *
     * @param buyerId 买家账号（键分区维度：DB 唯一键是 {@code (buyer_id, idem_key)}，
     *                不带 buyerId 会让不同买家的同名键互相 409）
     * @param idemKey 客户端 {@code Idempotency-Key}
     * @return {@code true} = 首次（或 Redis 不可用降级）；{@code false} = 同键已被占用 → 调用方翻 3008
     */
    boolean tryClaim(long buyerId, String idemKey);

    /**
     * 释放槽位（首次执行失败且不是幂等冲突时调用，使同一键可重试；冲突时不释放）。
     *
     * @param buyerId 买家账号
     * @param idemKey 客户端 {@code Idempotency-Key}
     */
    void release(long buyerId, String idemKey);
}