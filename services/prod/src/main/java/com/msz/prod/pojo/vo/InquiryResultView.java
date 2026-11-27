package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 询价受理响应（契约 {@code InquiryResult}）：{@code inquiryId}（{@code inq_} 前缀）+
 * {@code status=PENDING}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record InquiryResultView(
        String inquiryId,
        String status) {
}