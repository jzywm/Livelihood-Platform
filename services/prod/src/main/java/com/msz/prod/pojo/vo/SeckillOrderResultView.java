package com.msz.prod.pojo.vo;

/**
 * 秒杀下单响应（契约 {@code SeckillOrderResult}）。
 *
 * <p><b>字段逐字对齐</b>：{@code orderId}（可空，本接口未建单恒 {@code null}）、{@code actId}、
 * {@code seckillVoucher}、{@code deductStatus}（成功恒 {@code DEDUCTED}）、{@code remainingStock}
 * （DB 对账后的活动余量，D22）。</p>
 *
 * <p>不加 {@code NON_NULL}：{@code orderId} 的契约语义是「未建单时为 null」，
 * 省略键会把「已建单」与「未建单」混为一谈。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SeckillOrderResultView(
        String orderId,
        String actId,
        String seckillVoucher,
        String deductStatus,
        long remainingStock) {
}