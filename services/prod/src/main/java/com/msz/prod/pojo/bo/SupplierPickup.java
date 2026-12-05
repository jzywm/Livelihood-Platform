package com.msz.prod.pojo.bo;

/**
 * 供应商取货点读取的用例输出（{@code GET /prod/internal/suppliers/{supplierId}/pickup} 的 {@code data}）。
 *
 * <p><b>三种结果逐条对齐契约</b>（口径 C-21 / 设计 D1）：</p>
 * <ol>
 *   <li>{@code supplierId} 查无绑定行 → 用例抛 {@code 404 + 3006}，<b>不返回</b>本对象（不以空对象表达）；</li>
 *   <li>有绑定行、取货点三列齐备 → 本对象带 {@link SupplierPickupPoint}；</li>
 *   <li>有绑定行、三列不全（含部分登记） → 本对象 {@code pickup=null}，绑定本身仍然有效。</li>
 * </ol>
 *
 * <p><b>{@code status} 是 DDL 枚举原值</b>（{@code ACTIVE} / {@code DISABLED}）：{@code DISABLED}
 * 按契约原样返回、<b>不视为未绑定</b>（只有查无行才是 404 + 3006）；调用方（TRADE）自行 fail-closed。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param supplierId 供应商编号（回显路径参数归一后的值，{@code s_} 前缀）
 * @param status     绑定状态（{@code ACTIVE} / {@code DISABLED}，DDL 枚举原值）
 * @param pickup     取货点；未登记或部分登记时为 {@code null}
 */
public record SupplierPickup(String supplierId, String status, SupplierPickupPoint pickup) {
}