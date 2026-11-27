package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 选品广场一行响应（{@code MarketPage.list[]}，契约 {@code MarketItem}）。
 *
 * <p>字段与契约逐条对齐：{@code itemId} 字符串、{@code price} 字符串小数（{@code decimal(18,2)}，
 * 视图映射层格式化）、{@code creditScore} number、{@code traceComplete} 恒 {@code false}
 * （C-09 已废弃，无溯源数据源）。{@code unit} / {@code supplierName} / {@code imageKeys} 可空，
 * 空值不输出（{@link JsonInclude.Include#NON_NULL}）。不含契约外字段。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MarketItemView(
        String itemId,
        String name,
        String category,
        String price,
        String unit,
        String supplierName,
        double creditScore,
        boolean traceComplete,
        List<String> imageKeys) {
}