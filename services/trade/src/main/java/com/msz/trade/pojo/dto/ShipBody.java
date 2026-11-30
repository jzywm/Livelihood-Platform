package com.msz.trade.pojo.dto;

import jakarta.validation.constraints.Size;

/**
 * {@code POST /trade/orders/{orderId}/ship} 请求体（openapi.yaml {@code ShipRequest}）。
 *
 * <p><b>两个字段都可选</b>：契约 {@code ShipRequest} 无 {@code required} 列表；{@code order} 表也没有
 * 物流列（er.md §6.1），故本组只做形状校验 + 日志留痕，不落库、不臆造列（加列属 schema 变更，
 * 不在本组写域）。{@code logisticsNo ≤ 64} / {@code carrier ≤ 50} 与契约 {@code maxLength} 一致，
 * 超长 → {@code 1002}。</p>
 *
 * @param logisticsNo 物流单号（可选，≤64）
 * @param carrier     承运方（可选，≤50）
 */
public record ShipBody(
        @Size(max = 64, message = "logisticsNo 超长（≤64）") String logisticsNo,
        @Size(max = 50, message = "carrier 超长（≤50）") String carrier) {
}