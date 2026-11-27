package com.msz.prod.pojo.vo;

/**
 * 秒杀活动条目响应（契约 {@code SeckillActivity}，10 个字段逐字对齐）。
 *
 * <p><b>商品部分复用选品广场</b>：{@code item} 直接内嵌 {@link MarketItemView}
 * （契约 {@code SeckillActivity.item → MarketItem}，D3：前端不为秒杀建第二套卡片渲染）。</p>
 *
 * <p><b>库存（D22 活动库存独立分配）</b>：{@code totalStock} / {@code remainingStock} 来自
 * {@code seckill_sku} 账本求和，{@code soldRatio} = ({@code totalStock} - {@code remainingStock}) /
 * {@code totalStock}（{@code totalStock=0} 时取 {@code 0}）。</p>
 *
 * <p>时间字段按契约 {@code format: date-time} 输出 ISO-8601 字符串（与 {@code MyItemView.createdAt}
 * 同口径，{@code Instant.toString()}）；{@code status} 取派生状态
 * （{@code UPCOMING} / {@code ONGOING} / {@code ENDED}）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SeckillActivityView(
        String actId,
        MarketItemView item,
        String seckillPrice,
        long totalStock,
        long remainingStock,
        double soldRatio,
        int purchaseLimit,
        String status,
        String startAt,
        String endAt) {
}