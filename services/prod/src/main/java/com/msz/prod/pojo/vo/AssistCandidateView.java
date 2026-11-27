package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 决策辅助候选响应（契约 {@code AssistCandidate}）。
 *
 * <p><b>只输出有数据源的字段</b>：{@code detectionReport}（批次报告名称/有效期）、
 * {@code fulfillmentRate}（履约率）、{@code distanceKm}（距地）在本服务都没有权威源
 * （CRED 端口只给信用分与维度；{@code item} 表无坐标/报告有效期元数据），故不构造字段。
 * 契约对这三项都是非必填，省略不违约束。</p>
 *
 * <p>{@code traceComplete} 恒 {@code false}（C-09 已废弃），且不参与任何过滤或排序。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AssistCandidateView(
        String supplierId,
        String supplierName,
        double creditScore,
        List<CreditDimensionView> creditDims,
        boolean trusted,
        String priceRange,
        boolean traceComplete,
        List<String> itemIds) {
}