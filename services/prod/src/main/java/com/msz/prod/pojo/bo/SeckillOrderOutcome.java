package com.msz.prod.pojo.bo;

/**
 * 秒杀下单结果（用例输出，契约 {@code SeckillOrderResult} 的应用层形态）。
 *
 * <p><b>订单号恒为 {@code null}</b>：本接口不代建 TRADE 订单，前端以 {@code seckillVoucher}
 * 调 {@code POST /trade/orders} 建单后回填（契约 {@code orderId.nullable}）。</p>
 *
 * <p><b>余量口径（D22）</b>：{@code remainingStock} 取 DB 的 {@code Σ(stock - sold)}（最终对账结果），
 * 不是 Redis 计数器的瞬时值，避免两套账在补偿路径上短暂不一致。</p>
 *
 * @param actId          活动编号
 * @param itemId         活动关联商品（凭证三元校验用，{@code item_} 前缀）
 * @param seckillVoucher 一次性凭证（{@code skv_} 前缀）
 * @param orderId        订单号（本接口恒 {@code null}）
 * @param remainingStock 扣减后的活动剩余库存（DB 对账值）
 * @param deductStatus   扣减结果（成功恒 {@code DEDUCTED}）
 */
public record SeckillOrderOutcome(
        String actId,
        String itemId,
        String seckillVoucher,
        String orderId,
        long remainingStock,
        String deductStatus) {
}