package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 信用分构成响应（契约 {@code CreditScoreResult}，openapi.yaml:1073）。
 *
 * <p>必填键与契约一致：{@code subjectId} / {@code subjectType} / {@code score} / {@code dims} /
 * {@code updatedAt}；不含 {@code deductions}（那是 CRED-13 的 {@link ScoreMineView}）。</p>
 *
 * @param subjectId   对外主体号（{@code m_} / {@code p_} 前缀或供应商裸号）
 * @param subjectType 主体类型
 * @param score       信用分 0~100
 * @param dims        维度构成（M1 两维，权重和 1）
 * @param updatedAt   更新时间（ISO-8601 instant）
 */
public record CreditScoreView(String subjectId, String subjectType, BigDecimal score,
                              List<ScoreDimView> dims, String updatedAt) {
}