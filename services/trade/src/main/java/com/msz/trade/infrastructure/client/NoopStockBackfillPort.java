package com.msz.trade.infrastructure.client;

import com.msz.trade.application.port.StockBackfillCommand;
import com.msz.trade.application.port.StockBackfillPort;
import com.msz.trade.application.port.StockBackfillResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 库存回补出口默认实现（任务 6.1 / design D7 / 口径 {@code P-30}）：<b>只记日志、返回未执行</b>。
 *
 * <p><b>为什么不执行</b>：普通库存账本 {@code sku.stock} 在 PROD 侧尚不存在（design 事实一条），
 * 秒杀活动库存由 PROD 抢购链路扣减、TRADE 没有回补接口。此时任何「已回补」都是假状态，
 * 所以默认实现只打一条可辨识日志并返回 {@code executed=false}。</p>
 *
 * <p><b>可辨识日志</b>：固定包含「回补待定 P-30」——运维/联调按这个字符串就能确认
 * 「回补出口被触发但机制未定档」，且<b>不会</b>出现「已回补」字样（spec 明令响应与日志口径）。</p>
 *
 * <p><b>幂等由 {@code application/order/StockBackfillOutlet} 保证</b>：同一订单至多调到这里一次；
 * 本类自身无状态，替换成真实实现时不需要改调用方。</p>
 */
public final class NoopStockBackfillPort implements StockBackfillPort {

    private static final Logger log = LoggerFactory.getLogger(NoopStockBackfillPort.class);

    /** 可辨识日志的固定片段（spec「回补未落地可辨识」的断言目标）。 */
    public static final String PENDING_MARKER = "回补待定 P-30";

    @Override
    public StockBackfillResult backfill(StockBackfillCommand command) {
        long orderId = command == null ? -1L : command.orderId();
        String trigger = command == null ? "" : command.trigger();
        log.info("{}：本次不执行库存回补（orderId={}，trigger={}，机制未定档 P-30 / 无 sku.stock 账本）",
                PENDING_MARKER, orderId, trigger);
        return StockBackfillResult.skipped(PENDING_MARKER);
    }
}