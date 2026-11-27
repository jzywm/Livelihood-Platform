package com.msz.prod.pojo.vo;

/**
 * 秒杀活动详情响应（契约 {@code SeckillActivityDetailResult}）。
 *
 * <p>{@code serverTime} 为服务端时间（倒计时基准）；{@code myPurchasedQuantity} 为当前账号在本活动
 * 已抢件数（Redis 一人一单记录，未参与为 {@code 0}）。{@code activity} 复用
 * {@link SeckillActivityView}（列表/详情同一形状）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SeckillActivityDetailView(SeckillActivityView activity, String serverTime, int myPurchasedQuantity) {
}