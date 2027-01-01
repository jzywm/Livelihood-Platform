package com.msz.prod.support;

import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * {@link ItemMapper} 的测试假件（不连数据库）：内存商品目录 + 与真实注解 SQL 同语义的
 * 「按状态 / 按供应商 / 按供应商+状态」分页读。
 *
 * <p>读方法（按状态 / 按供应商 / 按供应商+状态分页与会话）与真实注解 SQL 同语义；
 * 写方法（insert / approve / reject / delist）按真实 SQL 的「条件更新 + 影响行数」语义复刻：
 * 状态不匹配返回 {@code 0}（用例据此翻 {@code 3007}），成功才改内存行。
 * 组 7 的写用例测试复用本类，因此写路径不再是「调用即失败」的占位。</p>
 *
 * <p>排序口径与 Mapper 注解 SQL 对齐：{@code selectByStatus} 按 {@code updated_at ASC, item_id ASC}；
 * {@code selectBySupplier*} 按 {@code created_at DESC, item_id DESC}（{@code null} 时间排在最后）。</p>
 */
public final class FakeItemMapper implements ItemMapper {

    private final List<ItemEntity> rows = new ArrayList<>();

    /** 追加一行商品（价格与创建时间按契约字符串形态入参，便于测试构造）。 */
    public FakeItemMapper add(long itemId, String supplierId, String category, String name,
                              String price, String unit, String status, String createdAtIso) {
        ItemEntity row = new ItemEntity();
        row.setItemId(itemId);
        row.setSupplierId(supplierId);
        row.setCategory(category);
        row.setName(name);
        row.setPrice(price == null ? null : new BigDecimal(price));
        row.setUnit(unit);
        row.setStatus(status);
        row.setCreatedAt(createdAtIso == null ? null : Instant.parse(createdAtIso));
        row.setUpdatedAt(row.getCreatedAt());
        rows.add(row);
        return this;
    }

    /** 追加一行商品并设置详情字段（{@code item_} 前缀由用例拼，库内仍是 bigint）。 */
    public FakeItemMapper add(ItemEntity row) {
        rows.add(copy(row));
        return this;
    }

    /** 给已存在的行补详情列（{@code batchId} / {@code spec} / 两个 JSON 列）。 */
    public FakeItemMapper details(long itemId, String batchId, String spec,
                                  String imageKeysJson, String reportKeysJson) {
        ItemEntity row = find(itemId);
        if (row == null) {
            throw new IllegalArgumentException("测试商品不存在：" + itemId);
        }
        row.setBatchId(batchId);
        row.setSpec(spec);
        row.setImageKeys(imageKeysJson);
        row.setReportKeys(reportKeysJson);
        return this;
    }

    /** 当前内存行数。 */
    public int rowCount() {
        return rows.size();
    }

    /** 按主键取当前行（只读快照）。 */
    public ItemEntity row(long itemId) {
        ItemEntity row = find(itemId);
        return row == null ? null : copy(row);
    }

    @Override
    public int insert(ItemEntity item) {
        if (find(item.getItemId()) != null) {
            return 0;
        }
        rows.add(copy(item));
        return 1;
    }

    @Override
    public ItemEntity selectById(long itemId) {
        ItemEntity row = find(itemId);
        return row == null ? null : copy(row);
    }

    @Override
    public List<ItemEntity> selectBySupplier(String supplierId, int limit, int offset) {
        List<ItemEntity> matched = rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId))
                .sorted(byCreatedDesc())
                .toList();
        return page(matched, limit, offset);
    }

    @Override
    public List<ItemEntity> selectBySupplierAndStatus(String supplierId, String status, int limit, int offset) {
        List<ItemEntity> matched = rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId) && eq(row.getStatus(), status))
                .sorted(byCreatedDesc())
                .toList();
        return page(matched, limit, offset);
    }

    @Override
    public long countBySupplier(String supplierId) {
        return rows.stream().filter(row -> eq(row.getSupplierId(), supplierId)).count();
    }

    @Override
    public long countBySupplierAndStatus(String supplierId, String status) {
        return rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId) && eq(row.getStatus(), status))
                .count();
    }

    @Override
    public List<ItemEntity> selectByStatus(String status, int limit, int offset) {
        List<ItemEntity> matched = rows.stream()
                .filter(row -> eq(row.getStatus(), status))
                .sorted(Comparator.comparing(ItemEntity::getUpdatedAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparingLong(ItemEntity::getItemId))
                .toList();
        return page(matched, limit, offset);
    }

    @Override
    public List<ItemEntity> selectReviewing(int limit, int offset) {
        List<ItemEntity> matched = rows.stream()
                .filter(row -> eq(row.getStatus(), "REVIEWING"))
                .sorted(Comparator.comparing(ItemEntity::getCreatedAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparingLong(ItemEntity::getItemId))
                .toList();
        return page(matched, limit, offset);
    }

    @Override
    public long countReviewing() {
        return rows.stream().filter(row -> eq(row.getStatus(), "REVIEWING")).count();
    }

    @Override
    public int approve(long itemId, Instant reviewedAt, String reviewedBy, Instant updatedAt) {
        ItemEntity row = find(itemId);
        if (row == null || !"REVIEWING".equals(row.getStatus())) {
            return 0;
        }
        row.setStatus("LISTED");
        row.setReviewedAt(reviewedAt);
        row.setReviewedBy(reviewedBy);
        row.setUpdatedAt(updatedAt);
        return 1;
    }

    @Override
    public int reject(long itemId, String reason, Instant reviewedAt, String reviewedBy,
                      Instant updatedAt) {
        ItemEntity row = find(itemId);
        if (row == null || !"REVIEWING".equals(row.getStatus())) {
            return 0;
        }
        row.setStatus("DRAFT");
        row.setDelistReason(reason);
        row.setReviewedAt(reviewedAt);
        row.setReviewedBy(reviewedBy);
        row.setUpdatedAt(updatedAt);
        return 1;
    }

    @Override
    public int delist(long itemId, Instant delistedAt, String reason, Instant updatedAt) {
        ItemEntity row = find(itemId);
        if (row == null || !"LISTED".equals(row.getStatus())) {
            return 0;
        }
        row.setStatus("DELISTED");
        row.setDelistedAt(delistedAt);
        row.setDelistReason(reason);
        row.setUpdatedAt(updatedAt);
        return 1;
    }

    private static Comparator<ItemEntity> byCreatedDesc() {
        return Comparator.comparing(ItemEntity::getCreatedAt,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingLong(ItemEntity::getItemId)
                .reversed();
    }

    private static List<ItemEntity> page(List<ItemEntity> matched, int limit, int offset) {
        int from = Math.min(Math.max(offset, 0), matched.size());
        int to = Math.min(from + Math.max(limit, 0), matched.size());
        return matched.subList(from, to).stream().map(FakeItemMapper::copy).toList();
    }

    private ItemEntity find(long itemId) {
        return rows.stream().filter(row -> row.getItemId() == itemId).findFirst().orElse(null);
    }

    private static boolean eq(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }

    private static ItemEntity copy(ItemEntity source) {
        ItemEntity copy = new ItemEntity();
        copy.setItemId(source.getItemId());
        copy.setSupplierId(source.getSupplierId());
        copy.setCategory(source.getCategory());
        copy.setBatchId(source.getBatchId());
        copy.setName(source.getName());
        copy.setSpec(source.getSpec());
        copy.setPrice(source.getPrice());
        copy.setUnit(source.getUnit());
        copy.setImageKeys(source.getImageKeys());
        copy.setReportKeys(source.getReportKeys());
        copy.setStatus(source.getStatus());
        copy.setReviewedAt(source.getReviewedAt());
        copy.setReviewedBy(source.getReviewedBy());
        copy.setDelistedAt(source.getDelistedAt());
        copy.setDelistReason(source.getDelistReason());
        copy.setCreatedAt(source.getCreatedAt());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }
}
