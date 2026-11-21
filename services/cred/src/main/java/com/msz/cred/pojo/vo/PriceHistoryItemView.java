package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;

/**
 * 价目表版本历史项视图（契约 {@code PriceListHistoryItem}，openapi.yaml:882-893）。
 *
 * <p>只含 {@code version} 与 {@code updatedAt}：历史行本身可查（只增不改），但契约不要求回放条目内容。</p>
 */
public record PriceHistoryItemView(int version, LocalDateTime updatedAt) {
}