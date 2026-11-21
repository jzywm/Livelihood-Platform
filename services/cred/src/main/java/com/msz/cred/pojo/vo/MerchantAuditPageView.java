package com.msz.cred.pojo.vo;

import java.util.List;

/**
 * 监管核验分页视图（契约 {@code MerchantAuditPage}，openapi.yaml:721-729）。
 *
 * <p>扁平结构与 {@link MerchantPageView} 一致（design D10：{@code *PageView} 不包
 * {@code PageResult<T>}）。</p>
 */
public record MerchantAuditPageView(
        List<MerchantAuditItemView> list,
        long total,
        int page,
        int pageSize) {
}