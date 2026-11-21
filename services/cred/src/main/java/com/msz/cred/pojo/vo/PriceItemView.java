package com.msz.cred.pojo.vo;

/**
 * 价目条目视图（契约 {@code PriceListItem}，openapi.yaml:830-850）。
 *
 * <p><b>{@code price} 是字符串小数</b>：`er.md` §6 通用约定「金额 decimal(18,2) 存储、API 输出字符串
 * 小数（防浮点误差）」，故以 {@link java.math.BigDecimal#toPlainString()} 形态输出
 * （如 {@code "12.50"}），不输出 {@code 12.5} 与浮点数的科学计数法。</p>
 */
public record PriceItemView(String name, String spec, String unit, String price) {
}