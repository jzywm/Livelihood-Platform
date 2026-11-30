package com.msz.trade.application.port;

import java.math.BigDecimal;

/**
 * PROD 商品读结果（{@link ProdItemPort#fetch(String)} 的返回值；父 agent Ruling 1）。
 *
 * <p><b>字段口径</b>：{@code itemId} / {@code itemName} / {@code price} / {@code sellerId} /
 * {@code status} 是 Ruling 1 要求的最小集合；{@code category} 是 PROFILE 行为事件的聚合键
 * （{@code topicKey}，契约必填）唯一可得的来源，故一并读出——PROD {@code ItemDetail} 的
 * {@code category} 是必填字段，无需自拟值。</p>
 *
 * <p>{@code price} 是 {@link BigDecimal} 的<b>起售价</b>（PROD 契约按字符串小数输出
 * {@code "128.00"}，PROD 侧 {@code item.price} 语义已收窄为起售价，design D7）；
 * 客户端负责把字符串/数字两种形态都解析成 {@code BigDecimal}，不做 {@code double} 中转（design D13）。</p>
 *
 * <p>命名差异：契约字段是 {@code supplierId}，本端口按 Ruling 1 暴露为 {@code sellerId}
 * （交易域「卖家」= PROD 供应商），转换只在客户端一处完成。</p>
 *
 * @param itemId   商品编号（契约 {@code data.item.itemId}）
 * @param itemName 商品名（契约 {@code data.item.name}）
 * @param price    起售价（元，契约 {@code data.item.price}）
 * @param sellerId 卖家/供应商编号（契约 {@code data.item.supplierId}）
 * @param status   商品状态（契约 {@code data.item.status}，如 {@code LISTED}）
 * @param category 品类（契约 {@code data.item.category}，PROFILE {@code topicKey} 的来源）
 */
public record ProdItemInfo(
        String itemId,
        String itemName,
        BigDecimal price,
        String sellerId,
        String status,
        String category) {
}
