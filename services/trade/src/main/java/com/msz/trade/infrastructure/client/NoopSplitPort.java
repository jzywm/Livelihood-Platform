package com.msz.trade.infrastructure.client;

import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SplitResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 分账桩实现（任务 4.3；design D10）：本期注入的唯一 {@link SplitPort} 实现。
 *
 * <p><b>行为</b>：只记 INFO 日志、返回 {@code executed=false} + 可辨识原因「分账未执行」，
 * <b>不阻断</b>验收主流程。SETTLE 已随裁剪移除、{@code POST /settle/split/execute} 没有接收方，
 * 故本期不能真的执行分账；验收后订单详情 {@code split} 按契约回 {@code status=PENDING}
 * （金额可算、执行不可，design D10）。</p>
 *
 * <p><b>回补/退款由 P-30 承接</b>：取消释放托管与库存回补尚未裁决（口径 {@code P-30}），
 * 本类不记录「已回补」、不写「已执行」，日志与返回原因都明确写出承接口径。</p>
 *
 * <p><b>永不抛异常</b>（Ruling 2）：真实替换前，桩的任何异常都不能冒到验收主流程；
 * 因此日志记录单独包 try/catch。{@link #record(SplitCommand)} 是给用例注入「记录即抛异常」
 * 的测试缝（{@code protected}），验证兜底真的生效。</p>
 */
public class NoopSplitPort implements SplitPort {

    /** 可辨识原因 / 日志文本（任务验收要 grep 这段）。 */
    static final String REASON = "分账未执行";

    private static final Logger log = LoggerFactory.getLogger(NoopSplitPort.class);

    @Override
    public SplitResult execute(SplitCommand cmd) {
        try {
            record(cmd);
        } catch (RuntimeException e) {
            // 桩自身故障（含日志实现异常）一律吞掉：验收已被放款，不能因分账记录失败回滚
            log.error("分账桩记录日志失败，已吞掉异常、不阻断验收主流程（回补/退款由 P-30 承接）", e);
        }
        return new SplitResult(false, REASON + "（SETTLE 已裁；回补/退款由 P-30 承接）");
    }

    /**
     * 记录一条「未执行」日志（独立成方法，便于用例注入异常验证 try/catch）。
     *
     * @param cmd 分账命令（允许 {@code null}：桩对空命令也不抛异常）
     */
    protected void record(SplitCommand cmd) {
        if (cmd == null) {
            log.info("分账未执行 orderId= goodsAmount= feeAmount=；回补/退款由 P-30 承接");
            return;
        }
        log.info("分账未执行 orderId={} goodsAmount={} feeAmount={}；回补/退款由 P-30 承接",
                cmd.orderId(), cmd.goodsAmount(), cmd.feeAmount());
    }
}
