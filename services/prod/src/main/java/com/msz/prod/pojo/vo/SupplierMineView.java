package com.msz.prod.pojo.vo;

/**
 * 本人供应商绑定查询响应（{@code GET /prod/suppliers/mine} 的 {@code data}），
 * 字段逐字对齐契约 {@code SupplierMineResult}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param supplierId 当前账户 ACTIVE 绑定对应的供应商编号
 */
public record SupplierMineView(String supplierId) {
}
