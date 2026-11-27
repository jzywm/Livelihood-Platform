package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 询价收件箱一行（用例输出；状态位与 {@code respondedAt} 已由
 * {@code application/inquiry/InquiryRules} 收敛）。
 *
 * <p>字段与契约 {@code InquiryItem} 一一对应；时间在视图层转 ISO-8601 字符串。
 * 本类只承载数据、不含业务方法（G-08）。</p>
 */
public record InquirySummary(
        String inquiryId,
        String supplierId,
        String itemId,
        String content,
        String quantity,
        String budget,
        String status,
        Instant respondedAt,
        Instant createdAt) {
}