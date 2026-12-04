package com.msz.prod.pojo.vo;

/**
 * 卖家账户权威映射的内部读响应（{@code GET /prod/internal/suppliers/{supplierId}/account} 的 {@code data}）。
 *
 * <p><b>字段名逐字对齐契约</b>：{@code accountId} / {@code status}——契约 {@code required}
 * 就是这两个字段，<b>不做二次包装</b>（不套 {@code binding}、不加 {@code supplierId} 回显）。
 * 调用方是 TRADE 的卖家账户适配器（口径 C-19），字段改名会让两侧各自维护一张映射表。</p>
 *
 * <p><b>{@code accountId} 是字符串</b>：契约声明 {@code type: string}；底层 {@code supplier_binding.account_id}
 * 是 {@code bigint UNSIGNED}（{@code er.md} §6.7），出口转十进制字符串，避免 JS/JSON 大数精度丢失。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；作为 {@code Envelope} 的类型参数以 {@code View} 结尾（G-09 / G-14）。</p>
 *
 * @param accountId 绑定的账户号（{@code supplier_binding.account_id} 的十进制字符串）
 * @param status    绑定状态，{@code ACTIVE} / {@code DISABLED}（{@code DISABLED} 视同未绑定）
 */
public record SupplierAccountView(String accountId, String status) {
}