package com.msz.prod.pojo.vo;

import java.math.BigDecimal;

/**
 * 供应商取货点视图（{@code GET /prod/internal/suppliers/{supplierId}/pickup} 的 {@code data.pickup}）。
 *
 * <p><b>字段名逐字对齐契约</b>：{@code detail} / {@code lng} / {@code lat}，契约 {@code required}
 * 就是这三项；本对象一旦出现就三项齐全，不做二次包装、不补 {@code null} 项。</p>
 *
 * <p><b>经纬度是 JSON number 但承载 {@link BigDecimal}</b>：契约声明 {@code type: number}，
 * 底层 {@code decimal(10,6)} 的 6 位小数原样输出（与登记值逐字一致），不经 {@code double} 中转。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；作为 {@code Envelope} 的嵌套类型以 {@code View} 结尾（G-09）。</p>
 *
 * @param detail 取货点详址（{@code supplier_binding.pickup_detail}）
 * @param lng    取货点经度（{@code supplier_binding.pickup_lng}，6 位小数）
 * @param lat    取货点纬度（{@code supplier_binding.pickup_lat}，6 位小数）
 */
public record SupplierPickupPointView(String detail, BigDecimal lng, BigDecimal lat) {
}