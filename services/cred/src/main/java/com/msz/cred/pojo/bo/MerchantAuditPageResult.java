package com.msz.cred.pojo.bo;

import java.util.List;

/**
 * 监管核验分页结果（design D10 扁平四键）。
 */
public record MerchantAuditPageResult(
        List<MerchantAuditItemResult> list,
        long total,
        int page,
        int pageSize) {
}