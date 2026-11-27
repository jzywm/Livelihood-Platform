package com.msz.prod.pojo.bo;

/**
 * 商品详情页的聚合结果（用例输出）：{@code item} + {@code supplierProfile}（契约
 * {@code ItemDetailResult}）。
 *
 * <p>两个子对象都来自本域 {@code item} 表与 CRED 只读快照，没有 TRACE 参与；
 * 详情页不因供应商未在 {@code supplier_binding} 登记而 404（只有 {@code item} 不存在才 404 + 3006）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemDetailAggregate(ItemSummary item, SupplierProfileSummary supplierProfile) {
}