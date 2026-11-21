package com.msz.cred.pojo.vo;

import java.util.List;

/**
 * 找好店分页视图（契约 {@code MerchantPage} = {@code PageResult} + {@code list}，openapi.yaml:680-688）。
 *
 * <p><b>扁平结构（design D10）</b>：{@code list/total/page/pageSize} 直接展开，不用
 * {@code Envelope<PageResult<T>>}（G-09/G-14 要求响应类型参数以 {@code View} 结尾）；
 * {@code pageSize} 已被公共层 {@code PageResult} 构造器夹紧为 ≤100，本服务不二次夹紧。</p>
 */
public record MerchantPageView(
        List<MerchantListItemView> list,
        long total,
        int page,
        int pageSize) {
}