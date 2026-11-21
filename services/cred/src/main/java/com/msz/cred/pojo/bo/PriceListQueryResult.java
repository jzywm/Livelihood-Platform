package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 价目表查询结果（当前公示版本 + 版本历史）。
 */
public record PriceListQueryResult(
        List<PriceItemResult> items,
        int version,
        LocalDateTime updatedAt,
        List<PriceHistoryItemResult> history) {
}