package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.ItemSkuList;
import com.msz.prod.pojo.bo.SkuSummary;
import com.msz.prod.pojo.vo.SkuListView;
import com.msz.prod.pojo.vo.SkuView;
import java.util.List;

/**
 * 商品规格列表 → {@link SkuListView} 的视图映射（PRD-4）。
 *
 * <p>{@code price} 的字符串化走 {@link PriceText}（decimal(18,2) → 两位小数字符串），
 * 与商品详情/列表的价格口径一致；{@code available} 已在用例内派生，本类不再计算。</p>
 */
public final class SkuViewMapper {

    private SkuViewMapper() {
    }

    /** 用例输出映射（不分页，全量规格）。 */
    public static SkuListView toView(ItemSkuList skuList) {
        List<SkuView> views = skuList.skus().stream()
                .map(SkuViewMapper::toView)
                .toList();
        return new SkuListView(skuList.itemId(), views);
    }

    /** 单条规格映射。 */
    public static SkuView toView(SkuSummary sku) {
        return new SkuView(
                sku.skuId(),
                sku.spec(),
                PriceText.format(sku.price()),
                sku.stock(),
                sku.available());
    }
}