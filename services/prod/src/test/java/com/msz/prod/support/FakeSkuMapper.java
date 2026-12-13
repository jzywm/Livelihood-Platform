package com.msz.prod.support;

import com.msz.prod.pojo.entity.SkuEntity;
import com.msz.prod.repository.SkuMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * {@link SkuMapper} 的测试假件（不连数据库）：内存规格行 + 与真实注解 SQL 同语义的
 * 「按商品取全量规格」读（排序 {@code spec ASC, sku_id ASC}）。
 *
 * <p>用于 PRD-4（{@code GET /prod/items/{itemId}/skus}）的用例/控制器测试；不实现写路径
 * （{@code sku.stock} 扣减与回补随 P-30 收口）。</p>
 */
public final class FakeSkuMapper implements SkuMapper {

    private final List<SkuEntity> rows = new ArrayList<>();

    /** 追加一行规格（价格按契约字符串形态入参，便于测试构造）。 */
    public FakeSkuMapper add(long skuId, long itemId, String spec, String price, int stock) {
        SkuEntity row = new SkuEntity();
        row.setSkuId(skuId);
        row.setItemId(itemId);
        row.setSpec(spec);
        row.setPrice(price == null ? null : new BigDecimal(price));
        row.setStock(stock);
        row.setVersion(0);
        rows.add(row);
        return this;
    }

    /** 当前内存行数。 */
    public int rowCount() {
        return rows.size();
    }

    @Override
    public List<SkuEntity> selectByItemId(long itemId) {
        return rows.stream()
                .filter(row -> row.getItemId() == itemId)
                .sorted(Comparator.comparing(SkuEntity::getSpec,
                                Comparator.nullsFirst(Comparator.naturalOrder()))
                        .thenComparingLong(SkuEntity::getSkuId))
                .map(FakeSkuMapper::copy)
                .toList();
    }

    private static SkuEntity copy(SkuEntity source) {
        SkuEntity target = new SkuEntity();
        target.setSkuId(source.getSkuId());
        target.setItemId(source.getItemId());
        target.setSpec(source.getSpec());
        target.setPrice(source.getPrice());
        target.setStock(source.getStock());
        target.setVersion(source.getVersion());
        target.setCreatedAt(source.getCreatedAt());
        target.setUpdatedAt(source.getUpdatedAt());
        return target;
    }
}