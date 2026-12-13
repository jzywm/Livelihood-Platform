package com.msz.prod.pojo.bo;

import java.math.BigDecimal;

/**
 * 单个商品规格的用例输出（PRD-4）：{@code skuId} / {@code spec} / {@code price} / {@code stock}
 * 取 {@code sku} 表（er.md §6.8），{@code available} 由服务端按 {@code stock > 0} 派生
 * （契约 {@code SkuView.available}，前端 MUST NOT 自行计算）。
 *
 * @param skuId     规格编号（API 输出 {@code sku_} 前缀串）
 * @param spec      规格名（无规格为空串，非 null）
 * @param price     该规格成交价（元，string 小数口径由视图格式化）
 * @param stock     可售库存（普通库存账本，不含秒杀活动库存）
 * @param available 是否可售（= {@code stock > 0}，服务端派生）
 */
public record SkuSummary(String skuId, String spec, BigDecimal price, int stock, boolean available) {
}