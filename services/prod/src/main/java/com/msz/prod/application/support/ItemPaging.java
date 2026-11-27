package com.msz.prod.application.support;

import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.util.ArrayList;
import java.util.List;

/**
 * {@code item} 表的只读分页扫描工具：把 Mapper 的单页查询聚成「全部 LISTED 行 / 某供应商全部在售行」。
 *
 * <p><b>为什么在应用层拼页</b>：组 6 的写域不含 {@code repository/**}，不能给 {@code ItemMapper}
 * 新增带筛选/排序的检索语句；本组先按既有索引 {@code idx_status_updated}（{@code selectByStatus}）
 * 与 {@code idx_supplier_status}（{@code selectBySupplierAndStatus}）分页取数，筛选、排序与分页在
 * {@code MarketSearchQuery} / {@code AssistQuery} / {@code SupplierProfileQuery} 内完成。
 * 这是本组的已知取舍（已登记为交付说明），不是最终检索形态。</p>
 *
 * <p><b>不跨表 JOIN、不写 UNION</b>：每页都走同一个单表 Mapper 方法；{@code limit} 固定
 * {@link #BATCH_SIZE}，直到返回行数不足一页即结束。</p>
 */
public final class ItemPaging {

    /** 每批取数条数（与契约 {@code pageSize} 上限一致，减少往返次数）。 */
    public static final int BATCH_SIZE = 100;

    private ItemPaging() {
    }

    /**
     * 取全部 {@code status=LISTED} 行（选品广场 / 决策辅助的候选池）。
     *
     * @param mapper 已由会话打开的 {@link ItemMapper}
     * @return 按 Mapper 的 {@code updated_at ASC, item_id ASC} 顺序返回的全部在售行
     */
    public static List<ItemEntity> allListed(ItemMapper mapper) {
        List<ItemEntity> rows = new ArrayList<>();
        int offset = 0;
        while (true) {
            List<ItemEntity> page = mapper.selectByStatus("LISTED", BATCH_SIZE, offset);
            if (page == null || page.isEmpty()) {
                break;
            }
            rows.addAll(page);
            if (page.size() < BATCH_SIZE) {
                break;
            }
            offset += BATCH_SIZE;
        }
        return List.copyOf(rows);
    }

    /**
     * 取某供应商全部 {@code status=LISTED} 行（供应商主页的在售商品）。
     *
     * @param mapper     已由会话打开的 {@link ItemMapper}
     * @param supplierId 供应商编号（来自 {@code supplier_binding} 或 {@code item.supplier_id}）
     * @return 按 Mapper 的 {@code created_at DESC, item_id DESC} 顺序返回的全部在售行
     */
    public static List<ItemEntity> allListedBySupplier(ItemMapper mapper, String supplierId) {
        List<ItemEntity> rows = new ArrayList<>();
        int offset = 0;
        while (true) {
            List<ItemEntity> page = mapper.selectBySupplierAndStatus(supplierId, "LISTED", BATCH_SIZE, offset);
            if (page == null || page.isEmpty()) {
                break;
            }
            rows.addAll(page);
            if (page.size() < BATCH_SIZE) {
                break;
            }
            offset += BATCH_SIZE;
        }
        return List.copyOf(rows);
    }
}