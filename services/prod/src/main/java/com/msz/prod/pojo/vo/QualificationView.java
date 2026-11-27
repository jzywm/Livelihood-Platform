package com.msz.prod.pojo.vo;

/**
 * 供应商资质一维响应（契约 {@code qualifications[]} 的元素形状）。
 *
 * <p><b>不实例化</b>：C-09 裁剪后无资质权威数据源，供应商主页的 {@code qualifications} 固定返回
 * 空数组 {@code []}（task 6.1 / 6.4）。保留本类型只为让空数组在契约类型上仍是「资质对象数组」，
 * 而不是 {@code Object[]}；不伪造任何证照数据。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record QualificationView(String type, String name, String no, String validTo) {
}