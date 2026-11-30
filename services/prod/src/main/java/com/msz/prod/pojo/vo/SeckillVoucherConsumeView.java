package com.msz.prod.pojo.vo;

/**
 * 秒杀凭证核销响应（内部核销接口的 {@code data}）。
 *
 * <p><b>字段逐字</b>：{@code actId} / {@code itemId} / {@code quantity}——与凭证 Hash
 * {@code prod:seckill:voucher:{voucher}} 的三个字段同名同序，避免调用方在两种命名间做映射。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；{@code Envelope} 类型参数以 {@code View} 结尾（G-09）。</p>
 *
 * @param actId    活动编号
 * @param itemId   活动关联商品（{@code item_} 前缀）
 * @param quantity 凭证件数
 */
public record SeckillVoucherConsumeView(String actId, String itemId, int quantity) {
}