package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 我的信用分响应（契约 {@code ScoreMineResult}，openapi.yaml:1117）：
 * {@code CreditScoreResult} + 可申诉的 {@code deductions}。
 *
 * <p>按登录主体自动定位，<b>不接受任何身份入参</b>（openapi「按登录主体自动定位，无需传参」）。</p>
 *
 * @param subjectId   对外主体号
 * @param subjectType 主体类型
 * @param score       信用分 0~100
 * @param dims        维度构成
 * @param updatedAt   更新时间（ISO-8601 instant）
 * @param deductions  扣分明细（每项带 {@code appealable}）
 */
public record ScoreMineView(String subjectId, String subjectType, BigDecimal score,
                            List<ScoreDimView> dims, String updatedAt,
                            List<ScoreDeductionView> deductions) {
}