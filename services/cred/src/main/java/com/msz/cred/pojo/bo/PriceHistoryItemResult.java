package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;

/**
 * 价目表版本历史项结果（{@code version} + {@code updatedAt}）。
 */
public record PriceHistoryItemResult(int version, LocalDateTime updatedAt) {
}