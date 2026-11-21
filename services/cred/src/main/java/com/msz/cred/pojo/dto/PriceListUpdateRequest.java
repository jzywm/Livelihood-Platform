package com.msz.cred.pojo.dto;

import java.util.List;

/**
 * 价目表维护入参（CRED-07，契约 {@code PriceListUpdateRequest}，openapi.yaml:851-864）。
 *
 * <p>{@code items} 与 {@code version} 都是契约 {@code required}（缺失 → 1001）；{@code version} 是
 * 乐观锁期望值，与当前最大版本不等 → 3007 且不新增行。</p>
 */
public record PriceListUpdateRequest(
        List<PriceItemRequest> items,
        Integer version) {
}