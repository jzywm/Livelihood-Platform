package com.msz.trade.application.port;

/**
 * 库存回补出口入参（任务 6.1 / design D7 / 口径 {@code P-30}）。
 *
 * <p><b>只带定位与来源，不带任何库存数字</b>：回补机制尚未定档，TRADE 现在既没有
 * {@code sku.stock} 账本、也没有扣减记录，任何「应回补数量」都只能是伪造值。因此本命令只携带
 * 订单号与触发来源，具体数量由回补机制定档后的实现自行从权威账本取。</p>
 *
 * @param orderId 订单 ID（雪花；同订单只允许一次回补）
 * @param trigger 触发来源：{@code CANCEL}（买家取消）或 {@code TIMEOUT_CLOSE}（超时关单）
 */
public record StockBackfillCommand(long orderId, String trigger) {
}