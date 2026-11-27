package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 上架受理响应（契约 {@code ItemSubmitResult}）：{@code itemId} + {@code status=REVIEWING}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ItemSubmitView(String itemId, String status) {
}