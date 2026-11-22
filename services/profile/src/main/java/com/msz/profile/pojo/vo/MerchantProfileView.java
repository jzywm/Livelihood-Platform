package com.msz.profile.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 商铺画像响应视图（契约 {@code GET /profile/merchants/{merchantId}} 的 {@code Envelope.data}，
 * {@code MerchantProfileResult}，任务 7.2）。
 *
 * <p>字段严格取 {@code services/profile/docs/openapi.yaml}：必填 {@code merchantId} / {@code features} /
 * {@code updatedAt}，可选 {@code merchantName} / {@code creditScore} / {@code riskLevel}。</p>
 *
 * <p><b>读时派生、不落库</b>：{@code creditScore} 来自 CRED {@code GET /cred/scores/{subjectId}} 的
 * {@code score}（C-10：按主体取分只认该字段），本服务不存、不另算（C8）；{@code riskLevel} 只由该分数
 * 按阈值派生（{@code HIGH < 60} / {@code MEDIUM 60~79} / {@code LOW ≥ 80}），分数缺失时
 * {@code creditScore=null} 且 {@code riskLevel=UNKNOWN}（不默认 LOW）。</p>
 *
 * <p><b>UNKNOWN 的契约登记</b>：openapi 当前 {@code riskLevel} 枚举只有 {@code HIGH/MEDIUM/LOW}，
 * 而任务口径要求「信用分缺失 → UNKNOWN」；本实现按任务输出 {@code UNKNOWN}，openapi 枚举待父侧
 * 收口时补登（本组不得改 {@code docs/**}）。</p>
 *
 * @param merchantId   商户编号（CRED 原样返回）
 * @param merchantName 商户名称（脱敏展示；CRED 已脱敏）
 * @param features     按 CRED 可得字段聚合的特征数组（不含无源特征）
 * @param creditScore  CRED 信用分 0~100；{@code null} = CRED 无该主体信用分记录
 * @param riskLevel    风险等级（HIGH / MEDIUM / LOW；信用分缺失为 UNKNOWN）
 * @param updatedAt    画像时间（优先 CRED 信用分 {@code updatedAt}，否则本次读时时刻）
 */
public record MerchantProfileView(
        String merchantId,
        String merchantName,
        List<MerchantFeatureView> features,
        BigDecimal creditScore,
        String riskLevel,
        String updatedAt) {
}