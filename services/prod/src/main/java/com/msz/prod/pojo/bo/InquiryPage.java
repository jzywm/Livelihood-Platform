package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 供应商询价收件箱分页结果（用例输出）：{@code supplier_id} 只来自归属解析链，
 * 避免用例直接返回 {@code PageResult<bo>}（G-09）。
 *
 * @param items    当前页（只含本人收到的询价）
 * @param total    本人收件箱总行数（+ 状态筛选）
 * @param page     归一后的页码
 * @param pageSize 归一后的每页条数（≤100）
 */
public record InquiryPage(List<InquirySummary> items, long total, int page, int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public InquiryPage {
        items = items == null ? List.of() : List.copyOf(items);
    }
}