package com.msz.trade.testsupport;

import com.msz.trade.application.port.StockBackfillCommand;
import com.msz.trade.application.port.StockBackfillPort;
import com.msz.trade.application.port.StockBackfillResult;
import java.util.ArrayList;
import java.util.List;

/**
 * 库存回补出口替身（任务 6.1 / 6.2 用例）：记录每次调用，可配置「抛异常」。
 *
 * <p>{@code callCount} 是「出口被真正调用几次」的唯一事实——{@code StockBackfillOutlet}
 * 的「同一订单只调用一次」就靠它断言；{@code throwOnCall} 用来验证「出口异常取消仍成功」。</p>
 */
public final class RecordingStockBackfillPort implements StockBackfillPort {

    private final List<StockBackfillCommand> commands = new ArrayList<>();

    private final List<StockBackfillResult> results = new ArrayList<>();

    private boolean throwOnCall;

    /** 让下一次（及之后）调用抛异常（模拟回补机制实现故障）。 */
    public RecordingStockBackfillPort throwing() {
        this.throwOnCall = true;
        return this;
    }

    @Override
    public StockBackfillResult backfill(StockBackfillCommand command) {
        commands.add(command);
        if (throwOnCall) {
            throw new IllegalStateException("模拟回补出口异常（测试替身）");
        }
        StockBackfillResult result = StockBackfillResult.skipped("测试替身：未执行");
        results.add(result);
        return result;
    }

    /** 最近一次出口返回结果（断言 executed=false 用）。 */
    public StockBackfillResult lastResult() {
        return results.isEmpty() ? null : results.get(results.size() - 1);
    }

    /** 被调用次数（断言「只调一次」）。 */
    public int callCount() {
        return commands.size();
    }

    /** 调用记录（订单号 + 触发来源）。 */
    public List<StockBackfillCommand> commands() {
        return List.copyOf(commands);
    }
}