package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 采购决策辅助结果（用例输出）：对应契约 {@code AssistResult}。
 *
 * <p><b>候选不足不硬凑</b>：{@code insufficient=true} 时给出 {@code notice} 文案；
 * 候选充足时 {@code notice} 为 {@code null}（视图层省略该键）。阈值常量在
 * {@code application/assist/AssistQuery} 内集中一处，避免视图层再判断。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；候选列表为不可变副本。</p>
 *
 * @param candidates   按信用分降序排列的候选（价格不参与加权，非竞价）
 * @param insufficient 候选不足（少于 {@code AssistQuery.MIN_CANDIDATES} 名）
 * @param notice       候选不足提示文案（充足时为 {@code null}）
 */
public record AssistCandidateSet(List<AssistCandidateValue> candidates, boolean insufficient, String notice) {

    /** 候选列表归一为不可变副本。 */
    public AssistCandidateSet {
        candidates = candidates == null ? List.of() : List.copyOf(candidates);
    }
}