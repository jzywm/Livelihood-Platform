package com.msz.prod.pojo.bo;

/**
 * 卖家账户绑定的用例输出（{@code GET /prod/internal/suppliers/{supplierId}/account} 的 {@code data} 来源）。
 *
 * <p><b>两个字段逐字对齐契约</b>（{@code services/prod/docs/openapi.yaml} 的
 * {@code x-external-interfaces} → {@code /prod/internal/suppliers/{supplierId}/account}）：
 * {@code accountId}（{@code supplier_binding.account_id}）与 {@code status}
 * （{@code ACTIVE} / {@code DISABLED}）。用例层只搬数据，不做名称映射（口径 C-19）。</p>
 *
 * <p><b>{@code accountId} 用 {@code long}</b>：{@code er.md} §6.7 定档 {@code account_id}
 * 为 {@code bigint UNSIGNED}（ACC 账户号，<b>不发号、无业务号前缀</b>）；
 * 出口视图按契约的 {@code string} 类型转成十进制字符串（防 JS 大数精度丢失）。</p>
 *
 * <p><b>{@code status=DISABLED} 不是错误</b>：解绑置状态、不删行（{@code er.md} §7.7），
 * 内部读接口按契约返回 {@code 200 + status=DISABLED}，由调用方（TRADE）负 fail-closed。
 * 「查无绑定行」才是 {@code 404 + 3006}，两者在用例层就分开，不合并成一个 Optional。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param accountId 绑定账户号（{@code supplier_binding.account_id}，ACC 账户号）
 * @param status    绑定状态（{@code ACTIVE} / {@code DISABLED}，DDL 枚举原值）
 */
public record SupplierAccountBinding(long accountId, String status) {
}