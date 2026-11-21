package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 信用分查询结果（应用层结果，CRED-12 / CRED-13 共用）。
 *
 * <p><b>脱敏口径</b>：信用分、维度构成与扣分明细均为 L3 脱敏公示数据（er.md §6.7），不含 L1/L2
 * 明文；本记录只承载已格式化的对外主体号（{@code m_} / {@code p_} 前缀或供应商裸号）。</p>
 *
 * <p>{@code deductions} 在 CRED-12 恒为空列表，仅 CRED-13「我的信用分」透出。</p>
 *
 * @param subjectId   对外主体号（已按主体类型格式化）
 * @param subjectType 主体类型字面量（MERCHANT / PERSON / SUPPLIER）
 * @param score       信用分 0~100
 * @param dims        维度构成（M1 两维）
 * @param deductions  扣分明细（可申诉；CRED-12 为空）
 * @param updatedAt   更新时间（ISO-8601 instant 文本）
 */
public record CreditScoreSummary(String subjectId, String subjectType, BigDecimal score,
                                 List<ScoreDimItem> dims, List<ScoreDeductionItem> deductions,
                                 String updatedAt) {
}