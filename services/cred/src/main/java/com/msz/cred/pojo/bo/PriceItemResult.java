package com.msz.cred.pojo.bo;

/**
 * 价目条目结果（{@code price} 已按 {@link java.math.BigDecimal#toPlainString()} 转字符串小数）。
 */
public record PriceItemResult(String name, String spec, String unit, String price) {
}