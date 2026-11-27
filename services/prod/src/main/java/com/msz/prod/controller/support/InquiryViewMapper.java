package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.InquirySummary;
import com.msz.prod.pojo.vo.InquiryItemView;

/**
 * {@code InquirySummary} → {@link InquiryItemView} 的视图映射。
 *
 * <p>时间输出 ISO-8601（契约 {@code format: date-time}）；{@code status} 与
 * {@code respondedAt} 已由 {@code application/inquiry/InquiryRules} 收敛，本类只做形状转换。</p>
 */
public final class InquiryViewMapper {

    private InquiryViewMapper() {
    }

    /** 单行映射。 */
    public static InquiryItemView toView(InquirySummary summary) {
        return new InquiryItemView(
                summary.inquiryId(),
                summary.supplierId(),
                summary.itemId(),
                summary.content(),
                summary.quantity(),
                summary.budget(),
                summary.status(),
                summary.createdAt() == null ? null : summary.createdAt().toString(),
                summary.respondedAt() == null ? null : summary.respondedAt().toString());
    }
}