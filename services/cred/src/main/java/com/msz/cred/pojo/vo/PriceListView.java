package com.msz.cred.pojo.vo;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 价目表公示视图（契约 {@code PriceListResult}，openapi.yaml:865-881）。
 *
 * <p>{@code version} 为当前公示版本（{@code max(version)}），{@code items} 为该版本条目；
 * design D15 下写入即 {@code PUBLISHED}，契约不暴露 {@code status}（`er.md` §5.7 评审项仍开放）。</p>
 */
public record PriceListView(List<PriceItemView> items, int version, LocalDateTime updatedAt) {
}