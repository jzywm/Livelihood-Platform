package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.AssistCandidateSet;
import com.msz.prod.pojo.bo.AssistCandidateValue;
import com.msz.prod.pojo.vo.AssistCandidateView;
import com.msz.prod.pojo.vo.AssistResultView;
import java.util.List;

/**
 * 决策辅助结果 → {@link AssistResultView} 的视图映射。
 *
 * <p>候选的 {@code traceComplete} 恒 {@code false}（C-09 已废弃）；无数据源的
 * {@code detectionReport} / {@code fulfillmentRate} / {@code distanceKm} 不构造字段；
 * 价格区间原样输出（平台不代定价，R-08）。</p>
 */
public final class AssistViewMapper {

    private AssistViewMapper() {
    }

    /** 结果映射（候选顺序由用例保证：信用分降序、同分按供应商号升序）。 */
    public static AssistResultView toView(AssistCandidateSet result) {
        List<AssistCandidateView> candidates = result.candidates().stream()
                .map(AssistViewMapper::toView)
                .toList();
        return new AssistResultView(candidates, result.insufficient(), result.notice());
    }

    private static AssistCandidateView toView(AssistCandidateValue candidate) {
        return new AssistCandidateView(
                candidate.supplierId(),
                candidate.supplierName(),
                candidate.creditScore(),
                SupplierProfileViewMapper.toViews(candidate.creditDims()),
                candidate.trusted(),
                candidate.priceRange(),
                false,
                candidate.itemIds());
    }
}