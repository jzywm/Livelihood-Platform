package com.msz.delivery.pojo.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

/**
 * 内部建单的商品清单元素（契约 {@code InternalOrderCreateRequest.items.items}：
 * {@code {itemId, qty}}，两字段必填，{@code qty} 最小 1）。
 *
 * <p>落库形态是 {@code delivery_order.items} 的 JSON 文本（{@code er.md} §6.1），元素形状就是本类；
 * 应用层只做序列化，不读取 PROD、不计算金额（红线 R-01：本期不沉淀资金）。</p>
 *
 * @param itemId 商品编号（PROD 域业务号，只读引用）
 * @param qty    数量（最小 1）
 */
public record DeliveryItemRequest(
        @NotBlank String itemId,
        @NotNull @Min(1) Integer qty) {
}