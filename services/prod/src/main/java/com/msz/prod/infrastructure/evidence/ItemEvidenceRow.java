package com.msz.prod.infrastructure.evidence;

import java.time.Instant;
import java.time.format.DateTimeFormatter;

/**
 * 一次状态迁移后的留痕行（design §2.4 / 变更设计 D5）：字段与顺序**上线后冻结**。
 *
 * <p>{@code rowData} 固定为 {@code item_id|status|reviewed_at|reviewed_by|delisted_at|delist_reason}
 * 六段竖线拼接，对应 {@code er.md} 的 {@code item} 行六个留痕字段（不新增列、不新增表）；任何空值
 * 一律归一为空串（不输出 {@code null}，否则同一行在不同 JVM 上会算出不同哈希）。</p>
 *
 * <p>时间字段按 {@link DateTimeFormatter#ISO_INSTANT}（UTC，毫秒/秒精度由 {@link Instant} 决定）输出，
 * 与 {@code HashChainService} 以 {@code occurredAt.toEpochMilli()} 参与哈希的口径一致。</p>
 *
 * @param itemId      商品号（链条键，一商品一条链）
 * @param status      迁移后的 {@code item.status} 名称
 * @param reviewedAt  审核时间（未审核为空）
 * @param reviewedBy  审核人（脱敏后的标识，未审核为空）
 * @param delistedAt  下架时间（未下架为空）
 * @param delistReason 下架/驳回理由（无理由为空）
 */
public record ItemEvidenceRow(
        String itemId,
        String status,
        Instant reviewedAt,
        String reviewedBy,
        Instant delistedAt,
        String delistReason) {

    /** 字段分隔符：上线后冻结，改动即等于全量历史链失效。 */
    public static final String FIELD_SEPARATOR = "|";

    /** 拼接为参与哈希的行数据；空值归一为空串，段数恒为 6。 */
    public String rowData() {
        return String.join(FIELD_SEPARATOR,
                text(itemId),
                text(status),
                instant(reviewedAt),
                text(reviewedBy),
                instant(delistedAt),
                text(delistReason));
    }

    private static String text(String value) {
        return value == null ? "" : value;
    }

    private static String instant(Instant value) {
        return value == null ? "" : DateTimeFormatter.ISO_INSTANT.format(value);
    }
}