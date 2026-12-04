package com.msz.trade.application.order;

import com.msz.trade.application.port.StockBackfillCommand;
import com.msz.trade.application.port.StockBackfillPort;
import com.msz.trade.application.port.StockBackfillResult;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 库存回补出口的唯一调用入口（任务 6.1 / design D7）。
 *
 * <p><b>两件事</b>：</p>
 * <ol>
 *   <li><b>同一订单只调用一次</b>：以订单 ID 为键做进程内「已触发」标记；第二次触发直接跳过。
 *       取消与超时关单可能先后命中同一订单（例如先取消成功、随后调度又扫到它），靠这一层保证
 *       出口不会被执行两次。标记在调用<b>之前</b>写入——出口抛异常也算「已触发」，
 *       不因一次失败而无限重试（机制未定档期间重试只会重复刷日志）。</li>
 *   <li><b>出口异常不影响业务</b>：取消/关单的状态已经提交，回补失败只能记 WARN，
 *       <b>不得</b>把异常抛回调用方（spec「出口异常不影响取消」）。</li>
 * </ol>
 *
 * <p><b>已知边界（DEVIATION，登记 NEEDS）</b>：标记是进程内的，多副本/重启后不共享。
 * 回补机制（{@code P-30}）未定档，现在既没有可写账本也没有去重表；机制定档时应改为
 * 「DB 条件更新 / 唯一键」这类跨副本幂等，本类是其唯一替换点。当前阶段同一订单在单进程内
 * 至多一次、跨进程最坏多一条「未执行」日志，不会产生任何真实库存变动（默认实现恒不执行）。</p>
 */
public final class StockBackfillOutlet {

    /** 触发来源：买家取消（契约 {@code /cancel}）。 */
    public static final String TRIGGER_CANCEL = "CANCEL";

    /** 触发来源：超时关单（任务 5.2 的自动动作）。 */
    public static final String TRIGGER_TIMEOUT_CLOSE = "TIMEOUT_CLOSE";

    private static final Logger log = LoggerFactory.getLogger(StockBackfillOutlet.class);

    private final StockBackfillPort port;

    /** 已触发过回补的订单 ID（进程内，见类注释的已知边界）。 */
    private final Set<Long> triggered = ConcurrentHashMap.newKeySet();

    /**
     * @param port 回补出口（默认桩，见 {@code infrastructure/client/NoopStockBackfillPort}）
     */
    public StockBackfillOutlet(StockBackfillPort port) {
        this.port = Objects.requireNonNull(port, "port");
    }

    /**
     * 触发一次回补（同一订单只真正调用出口一次）。
     *
     * @param orderId 订单 ID
     * @param trigger 触发来源（{@link #TRIGGER_CANCEL} / {@link #TRIGGER_TIMEOUT_CLOSE}）
     * @return 出口结果；重复触发或出口异常时返回「未执行」
     */
    public StockBackfillResult backfillOnce(long orderId, String trigger) {
        if (!triggered.add(orderId)) {
            log.info("库存回补已触发过，跳过（同一订单只调用一次）orderId={} trigger={}",
                    OrderNumbers.toApi(orderId), trigger);
            return StockBackfillResult.skipped("同一订单已触发过回补，本次跳过");
        }
        try {
            StockBackfillResult result = port.backfill(new StockBackfillCommand(orderId, trigger));
            log.info("库存回补出口已调用 orderId={} trigger={} executed={} reason={}",
                    OrderNumbers.toApi(orderId), trigger,
                    result != null && result.executed(),
                    result == null ? "出口返回 null" : result.reason());
            return result == null ? StockBackfillResult.skipped("出口返回 null") : result;
        } catch (RuntimeException e) {
            // spec「出口异常不影响取消」：状态已提交，回补失败只降级记 WARN
            log.warn("库存回补出口异常（已降级，不阻断取消/关单）orderId={} trigger={} cause={}",
                    OrderNumbers.toApi(orderId), trigger, e.toString());
            return StockBackfillResult.skipped("出口异常：" + e.getMessage());
        }
    }

    /** 该订单是否已触发过回补（只读视图，供日志/用例断言）。 */
    public boolean hasTriggered(long orderId) {
        return triggered.contains(orderId);
    }
}