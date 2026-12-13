package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 商品规格条目（契约 {@code SkuView}，PRD-4）。
 *
 * <p>{@code price} 为 string 小数（与 {@code item.price} 同一口径）；
 * {@code available} 由服务端按 {@code stock > 0} 派生（前端 MUST NOT 自行计算）；
 * {@code stock} 是普通库存账本 {@code sku.stock}，与秒杀活动库存
 * {@code seckill_sku.stock} 两套账、互不占用（D22）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SkuView(
        String skuId,
        String spec,
        String price,
        int stock,
        boolean available) {
}