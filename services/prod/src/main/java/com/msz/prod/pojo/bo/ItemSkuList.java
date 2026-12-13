package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 商品规格列表用例输出（{@code GET /prod/items/{itemId}/skus}，契约 {@code SkuList}）。
 *
 * <p><b>不分页</b>（D3）：单品规格数量有限，{@code skus} 全量返回；商品不存在由用例抛
 * {@code 404 + 3006}，本记录只在商品存在时构造。</p>
 *
 * @param itemId 商品编号（{@code item_} 前缀）
 * @param skus   该商品全部规格（无规格时为空列表，不臆造）
 */
public record ItemSkuList(String itemId, List<SkuSummary> skus) {
}