package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 采购决策辅助的一名候选（用例输出）：对应契约 {@code AssistCandidate} 中<b>有数据源</b>的字段。
 *
 * <p><b>无源字段一律不设</b>：{@code detectionReport}（批次报告名称/有效期）、
 * {@code fulfillmentRate}（履约率，CRED 端口只给信用分与维度）、{@code distanceKm}
 * （{@code item} 表无坐标）都不构造，视图层也不输出——不伪造、不占位。</p>
 *
 * <p><b>价格只做展示</b>：{@code priceRange} 由该供应商在售商品价格的最小~最大值拼成，
 * 平台不代定价、不做价格加权排序（R-08 / P-01）。{@code traceComplete} 恒 {@code false}
 * （C-09 已废弃），且<b>不参与候选过滤</b>（design D6 第 3 条）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；列表字段为不可变副本。</p>
 *
 * @param supplierId    供应商编号
 * @param supplierName  脱敏展示名
 * @param creditScore   信用分（CRED；候选门槛 ≥80，缺失信用分不入选）
 * @param creditDims    信用构成（CRED，可为空列表）
 * @param trusted       放心供应商标识（{@code creditScore >= 85}）
 * @param priceRange    价格区间与计价单位（如 {@code ¥128.00~135.00/袋}）
 * @param traceComplete 溯源完整度（恒 false）
 * @param itemIds       该供应商在售且命中的商品号
 */
public record AssistCandidateValue(
        String supplierId,
        String supplierName,
        double creditScore,
        List<CreditDimValue> creditDims,
        boolean trusted,
        String priceRange,
        boolean traceComplete,
        List<String> itemIds) {

    /** 列表字段归一为不可变副本。 */
    public AssistCandidateValue {
        creditDims = creditDims == null ? List.of() : List.copyOf(creditDims);
        itemIds = itemIds == null ? List.of() : List.copyOf(itemIds);
    }
}