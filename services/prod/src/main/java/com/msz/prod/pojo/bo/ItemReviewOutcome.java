package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 审核动作结果（用例输出，契约 {@code ReviewResult} 的字段来源）。
 *
 * <p>{@code status} 为迁移后的状态字面量（{@code LISTED} 或 {@code DRAFT}）；
 * {@code reviewedAt} / {@code reviewedBy} 为本动作回填值（{@code reviewedBy} 已脱敏）；
 * {@code reason} 只在驳回时有值。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemReviewOutcome(
        String itemId,
        String status,
        Instant reviewedAt,
        String reviewedBy,
        String reason) {
}