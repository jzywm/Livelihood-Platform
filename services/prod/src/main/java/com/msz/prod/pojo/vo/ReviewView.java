package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 审核动作响应（契约 {@code ReviewResult}）：{@code itemId} / {@code status} /
 * {@code reviewedAt} / {@code reviewedBy}（脱敏），驳回时追加 {@code reason}。
 *
 * <p>时间按 ISO-8601 字符串输出（契约 {@code format: date-time}）。
 * 本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ReviewView(
        String itemId,
        String status,
        String reviewedAt,
        String reviewedBy,
        String reason) {
}