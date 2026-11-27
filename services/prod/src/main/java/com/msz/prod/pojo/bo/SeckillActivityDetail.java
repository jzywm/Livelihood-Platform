package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 秒杀活动详情聚合（用例输出）：活动 + 服务端时间 + 本账号已抢件数。
 *
 * <p>{@code serverTime} 是倒计时基准（前端用 {@code endAt - serverTime} 算剩余秒数，避免本地时钟漂移）；
 * {@code myPurchasedQuantity} 取 Redis 一人一单记录的件数（{@code prod:seckill:user:{actId}:{accountId}}，
 * 不落用户购买记录表），未参与为 {@code 0}。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SeckillActivityDetail(SeckillActivitySummary activity, Instant serverTime, int myPurchasedQuantity) {
}