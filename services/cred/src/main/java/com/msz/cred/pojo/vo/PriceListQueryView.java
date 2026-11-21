package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 价目表查询视图（契约 {@code PriceListQueryResult} = {@code PriceListResult} + {@code history}，
 * openapi.yaml:894-903）。
 *
 * <p>当前公示版本与版本历史的扁平投影：{@code history} 条数等于库内版本行数（含当前版本）。</p>
 */
public record PriceListQueryView(
        List<PriceItemView> items,
        int version,
        LocalDateTime updatedAt,
        List<PriceHistoryItemView> history) {
}