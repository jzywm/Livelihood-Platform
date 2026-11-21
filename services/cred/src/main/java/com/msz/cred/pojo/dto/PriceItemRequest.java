package com.msz.cred.pojo.dto;

import java.math.BigDecimal;

/**
 * 价目条目入参（CRED-07，契约 {@code PriceListItem}，openapi.yaml:830-850）。
 *
 * <p><b>价格精度</b>：入参按 JSON number 解析为 {@link BigDecimal}（保留调用方小数位），落库前以
 * {@link BigDecimal#toPlainString()} 写入 JSON 列的字符串形态，避免浮点误差（`er.md` §6 通用约定）。</p>
 */
public record PriceItemRequest(
        String name,
        String spec,
        String unit,
        BigDecimal price) {
}