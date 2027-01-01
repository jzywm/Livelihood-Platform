package com.msz.prod.pojo.bo;

/**
 * 本人供应商绑定查询结果（用例输出）：仅承载 ACTIVE 绑定解析出的供应商号。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param supplierId 当前账户 ACTIVE 绑定对应的供应商编号
 */
public record SupplierMineBinding(String supplierId) {
}
