package com.msz.prod.controller.support;

import com.msz.prod.pojo.bo.ItemDetailAggregate;
import com.msz.prod.pojo.bo.ItemSummary;
import com.msz.prod.pojo.vo.ItemDetailResultView;
import com.msz.prod.pojo.vo.ItemDetailView;

/**
 * 商品详情聚合 → {@link ItemDetailResultView} 的视图映射。
 *
 * <p>本类刻意<b>不构造 {@code traceCode} / {@code riskNotice}</b>：两者无权威数据源，
 * {@link ItemDetailView} 也没有对应组件，因此响应里不会出现 {@code null} 占位（task 6.1）。</p>
 */
public final class ItemDetailViewMapper {

    private ItemDetailViewMapper() {
    }

    /** 聚合映射（{@code item} + {@code supplierProfile}）。 */
    public static ItemDetailResultView toView(ItemDetailAggregate aggregate) {
        ItemSummary item = aggregate.item();
        ItemDetailView itemView = new ItemDetailView(
                item.itemId(),
                item.name(),
                item.category(),
                PriceText.format(item.price()),
                item.unit(),
                item.spec(),
                item.imageKeys(),
                item.batchId(),
                item.reportKeys(),
                aggregate.supplierProfile().creditScore(),
                item.supplierId(),
                aggregate.supplierProfile().name(),
                item.status());
        return new ItemDetailResultView(itemView,
                SupplierProfileViewMapper.toView(aggregate.supplierProfile()));
    }
}