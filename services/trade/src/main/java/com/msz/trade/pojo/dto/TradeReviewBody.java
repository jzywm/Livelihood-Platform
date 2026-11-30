package com.msz.trade.pojo.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * {@code POST /trade/orders/{orderId}/review} 请求体（openapi.yaml {@code TradeReviewRequest}，
 * 逐字段对齐）。
 *
 * <p><b>校验边界</b>：{@code rating} 必填且 1~5（契约 {@code minimum: 1} / {@code maximum: 5}；
 * 越界 / 缺失 → Bean Validation 统一出口 {@code 400 + 1002}，Ruling 1 明文）；
 * {@code comment ≤ 1000}（契约 {@code maxLength: 1000}，也是库列宽度）；
 * {@code evidenceKeys} 可空（只在 {@code trade_review.evidence_keys} 存 OSS 对象键的 JSON）。</p>
 *
 * <p><b>为什么是 record</b>：07 号 G-08 禁止 {@code pojo/} 下出现非 static 实例方法；record 的
 * 访问器是编译器派生方法、不参与该规则；DTO 只承载形状，不含业务方法。</p>
 *
 * @param rating       评分 1~5 星（必填）
 * @param comment      评价内容（可选，≤1000）
 * @param evidenceKeys 证据附件 OSS 对象键（可选）
 */
public record TradeReviewBody(
        @NotNull(message = "rating 不能为空")
        @Min(value = 1, message = "rating 必须 ≥ 1")
        @Max(value = 5, message = "rating 必须 ≤ 5") Integer rating,
        @Size(max = 1000, message = "comment 超长（≤1000）") String comment,
        List<String> evidenceKeys) {
}