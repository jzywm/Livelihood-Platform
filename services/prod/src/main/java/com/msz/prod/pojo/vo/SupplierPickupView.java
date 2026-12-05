package com.msz.prod.pojo.vo;

/**
 * 供应商取货点读取的内部读响应（{@code GET /prod/internal/suppliers/{supplierId}/pickup} 的 {@code data}）。
 *
 * <p><b>字段名逐字对齐契约</b>：{@code supplierId} / {@code status} / {@code pickup}——不加包装、
 * 不改名（调用方是 TRADE 的取货点适配器，字段改名会让两侧各自维护一张映射表）。</p>
 *
 * <p><b>{@code pickup} 为 {@code null} 时必须显式输出该键</b>：本类<b>不加</b>
 * {@code @JsonInclude(NON_NULL)}（与本包其它视图「可选字段省略」的口径相反），因为契约
 * {@code pickup} 是显式可空字段、调用方要能区分「未登记」与「字段缺失」。</p>
 *
 * <p><b>{@code status} 是 DDL 枚举原值</b>（{@code ACTIVE} / {@code DISABLED}）：{@code DISABLED}
 * 原样返回、不视为未绑定（只有查无绑定行才是 {@code 404 + 3006}）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；作为 {@code Envelope} 的类型参数以 {@code View} 结尾
 * （G-09 / G-14）。</p>
 *
 * @param supplierId 供应商编号（路径参数，{@code s_} 前缀）
 * @param status     绑定状态，{@code ACTIVE} / {@code DISABLED}（DDL 枚举原值）
 * @param pickup     取货点；未登记或部分登记时 {@code null}（该键仍然输出）
 */
public record SupplierPickupView(String supplierId, String status, SupplierPickupPointView pickup) {
}