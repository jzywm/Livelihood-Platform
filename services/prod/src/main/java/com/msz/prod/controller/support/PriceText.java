package com.msz.prod.controller.support;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 价格字符串化的唯一落点（task 6.1）：{@code item.price} 是 {@code decimal(18,2)}，
 * 契约要求输出<b>字符串小数</b>（{@code "128.00"}），防 JS 大数/浮点误差。
 *
 * <p>比较在应用层用 {@link BigDecimal} 完成；本类只负责格式化，统一保留两位小数
 * （{@code setScale(2, HALF_UP)}），不转 {@code double}、不输出科学计数法。</p>
 *
 * <p>{@code null} 原样返回 {@code null}（由视图的 {@code @JsonInclude(NON_NULL)} 省略）。
 * 本类无状态。</p>
 */
public final class PriceText {

    /** 金额小数位（与 {@code er.md} 的 {@code decimal(18,2)} 一致）。 */
    private static final int SCALE = 2;

    private PriceText() {
    }

    /**
     * 格式化价格。
     *
     * @param price 数据库价格（{@code null} 允许）
     * @return 两位小数的普通字符串；{@code price == null} 时返回 {@code null}
     */
    public static String format(BigDecimal price) {
        if (price == null) {
            return null;
        }
        return price.setScale(SCALE, RoundingMode.HALF_UP).toPlainString();
    }
}