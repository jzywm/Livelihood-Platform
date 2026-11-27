package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 主动下架响应（契约 {@code DelistResult}）：{@code itemId} / {@code status} / {@code delistedAt}。
 *
 * <p>时间按 ISO-8601 字符串输出（契约 {@code format: date-time}）。
 * 本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record DelistView(String itemId, String status, String delistedAt) {
}