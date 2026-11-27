package com.msz.prod.pojo.bo;

/**
 * 询价受理结果（用例输出，契约 {@code InquiryResult} 的字段来源）：
 * {@code inquiryId}（{@code inq_} 前缀）+ {@code status=PENDING}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record InquiryCreated(
        String inquiryId,
        String status) {
}