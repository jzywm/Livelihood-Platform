package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * 秒杀活动一行（用例输出）：{@code seckill_activity} 行 + 活动库存求和 + 复用选品广场的商品卡。
 *
 * <p><b>库存口径（D22 两套账）</b>：{@code totalStock} = Σ{@code seckill_sku.stock}、
 * {@code remainingStock} = Σ({@code stock} - {@code sold})、{@code soldRatio} =
 * ({@code totalStock} - {@code remainingStock}) / {@code totalStock}——活动表不存库存列，
 * 三个值都由 {@code seckill_sku} 派生（{@code er.md} §6.5 注）。</p>
 *
 * <p><b>状态口径</b>：{@code status} 由 {@code now} 与 {@code startAt}/{@code endAt} 派生
 * （{@link com.msz.prod.application.seckill.SeckillStatusDeriver}），不由库内 {@code status} 列直接透传，
 * 因此列表/详情在 60s 校准间隙内也返回真实状态。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；{@code item} 是 {@link MarketItemSummary} 复用
 * （D3：秒杀不另建卡片结构）。</p>
 */
public record SeckillActivitySummary(
        String actId,
        MarketItemSummary item,
        BigDecimal seckillPrice,
        long totalStock,
        long remainingStock,
        double soldRatio,
        int purchaseLimit,
        String status,
        Instant startAt,
        Instant endAt) {
}