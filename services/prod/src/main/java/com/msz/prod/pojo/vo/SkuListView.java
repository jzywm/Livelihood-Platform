package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 商品规格列表响应（契约 {@code SkuList}，PRD-4）。
 *
 * <p><b>不分页</b>（D3）：{@code skus} 为该商品全部规格；商品不存在由用例抛
 * {@code 404 + 3006}。{@code skus} 中每条为 {@link SkuView}。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SkuListView(String itemId, List<SkuView> skus) {
}