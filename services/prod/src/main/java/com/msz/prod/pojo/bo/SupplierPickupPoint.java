package com.msz.prod.pojo.bo;

import java.math.BigDecimal;

/**
 * 供应商取货点（{@code GET /prod/internal/suppliers/{supplierId}/pickup} 的 {@code data.pickup} 来源）。
 *
 * <p><b>三项齐备才构造</b>：{@code detail} / {@code lng} / {@code lat} 任一为空（含空白详址）即视为
 * 「未登记」，用例层返回 {@code pickup=null} 而不是本对象的部分取值——契约
 * {@code pickup.required=[detail,lng,lat]}，<b>不允许</b>三项缺一漏出（Ruling：部分登记按未登记处理）。</p>
 *
 * <p><b>{@link BigDecimal} 承载经纬度</b>：对应 {@code supplier_binding.pickup_lng/pickup_lat}
 * 的 {@code decimal(10,6)}，保住 6 位小数原样（{@code 114.511000} 不缩成 {@code 114.511}）；
 * 用 {@code double} 中转会丢精度、也就不再与登记值逐字一致。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param detail 取货点详址（{@code pickup_detail}，{@code varchar(200)}）
 * @param lng    取货点经度（{@code pickup_lng}，{@code decimal(10,6)}）
 * @param lat    取货点纬度（{@code pickup_lat}，{@code decimal(10,6)}）
 */
public record SupplierPickupPoint(String detail, BigDecimal lng, BigDecimal lat) {
}