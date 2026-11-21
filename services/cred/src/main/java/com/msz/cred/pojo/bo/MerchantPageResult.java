package com.msz.cred.pojo.bo;

import java.util.List;

/**
 * 找好店分页结果（design D10：扁平四键，{@code page}/{@code pageSize} 取自公共层归一值）。
 */
public record MerchantPageResult(
        List<MerchantSummaryResult> list,
        long total,
        int page,
        int pageSize) {
}