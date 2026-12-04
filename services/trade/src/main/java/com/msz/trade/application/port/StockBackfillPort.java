package com.msz.trade.application.port;

/**
 * 库存回补单一可替换出口（任务 6.1 / design D7 / 口径 {@code P-30}）。
 *
 * <p><b>为什么只留出口、不实现机制</b>：PROD 没有 {@code sku.stock} 表，普通库存扣减在数据源上
 * 就不存在；秒杀活动库存由 PROD 的抢购链路扣减，TRADE 没有回补接口。此时在 TRADE 写「回补」
 * 只能造假日志，所以本变更只把出口立起来：默认实现只打一条可辨识日志并返回「未执行」，
 * 机制定档后替换实现即可，调用方（取消 / 超时关单）不需要改。</p>
 *
 * <p><b>调用约束</b></p>
 * <ul>
 *   <li>只允许在「取消」与「超时关单」两处调用，且一律经
 *       {@code application/order/StockBackfillOutlet}——它负责「同一订单只调用一次」；</li>
 *   <li>出口异常<b>不得</b>影响取消/关单的成功（由出口组件吞掉并记 WARN）；</li>
 *   <li>结果<b>不得</b>写进 HTTP 响应（契约：响应不含回补结果/剩余库存）。</li>
 * </ul>
 *
 * <p>实现位于 {@code infrastructure/client/NoopStockBackfillPort}（默认桩）；本接口位于
 * {@code application/port}，用例只依赖抽象（G-05）。</p>
 */
public interface StockBackfillPort {

    /**
     * 请求一次库存回补（是否真的执行由实现决定）。
     *
     * @param command 订单号 + 触发来源（不含库存数字）
     * @return 执行结果（默认实现恒「未执行」）
     */
    StockBackfillResult backfill(StockBackfillCommand command);
}