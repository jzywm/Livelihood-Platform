package com.msz.cred.pojo.bo;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 价目表公示结果（当前 {@code max(version)} 版本行）。
 */
public record PriceListResult(List<PriceItemResult> items, int version, LocalDateTime updatedAt) {
}