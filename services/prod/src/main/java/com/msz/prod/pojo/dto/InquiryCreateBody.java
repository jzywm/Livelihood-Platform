package com.msz.prod.pojo.dto;

/**
 * 询价请求体（契约 {@code InquiryRequest}；G-10 要求类型名以 {@code Body} 结尾）。
 *
 * <p><b>字段口径</b>：{@code content} 必填且 ≤1000 字（超长 HTTP 400、不落库）；
 * {@code supplierId} / {@code itemId} 二选一或同时，被询价对象不存在 → {@code 3006}；
 * {@code quantity} / {@code budget} 可选且各 ≤100 字。校验与错误码在
 * {@code application/inquiry/InquiryRules}，本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param supplierId 询价供应商（可选；存在性按 {@code supplier_binding} 判定）
 * @param itemId     询价商品（可选；存在性按本地 {@code item} 表判定）
 * @param content    询价内容（必填，≤1000）
 * @param quantity   用量（可选，≤100）
 * @param budget     预算（可选，≤100）
 */
public record InquiryCreateBody(
        String supplierId,
        String itemId,
        String content,
        String quantity,
        String budget) {
}