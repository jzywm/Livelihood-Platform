package com.msz.trade.infrastructure.client;

import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 建配送单桩实现（任务 4.3；design D9）：本期注入的唯一 {@link DeliveryPort} 实现。
 *
 * <p><b>行为</b>：只记 INFO 日志、返回 {@code created=false} + 可辨识原因「配送单未建」，
 * <b>不阻断</b>下单主流程。DELIVERY 建单接口在契约层缺失（{@code delivery/openapi.yaml} 的
 * {@code x-external-interfaces} 无 {@code internal/orders}，缺口登记 {@code P-34}），
 * 代码不能比契约多一个接口，故本期不发起任何出向调用。</p>
 *
 * <p><b>回补/退款由 P-30 承接</b>：取消 / 退款链路的库存回补与资金回补尚未裁决（口径
 * {@code P-30}），本类不记录「已建单」「已回补」，日志与返回原因都明确写出承接口径。</p>
 *
 * <p><b>永不抛异常</b>（Ruling 2）：桩的任何异常都不能冒到下单主流程；日志记录单独包
 * try/catch。{@link #record(DeliveryCommand)} 是给用例注入「记录即抛异常」的测试缝。</p>
 */
public class NoopDeliveryPort implements DeliveryPort {

    /** 可辨识原因 / 日志文本（任务验收要 grep 这段）。 */
    static final String REASON = "配送单未建";

    private static final Logger log = LoggerFactory.getLogger(NoopDeliveryPort.class);

    @Override
    public DeliveryResult createForOrder(DeliveryCommand cmd) {
        try {
            record(cmd);
        } catch (RuntimeException e) {
            // 桩自身故障（含日志实现异常）一律吞掉：下单已成功，不能因配送记录失败回滚
            log.error("配送桩记录日志失败，已吞掉异常、不阻断下单主流程（回补/退款由 P-30 承接）", e);
        }
        return new DeliveryResult(false, REASON + "（DELIVERY 建单契约缺失，见 P-34；回补/退款由 P-30 承接）");
    }

    /**
     * 记录一条「未建」日志（独立成方法，便于用例注入异常验证 try/catch）。
     *
     * @param cmd 建单命令（允许 {@code null}：桩对空命令也不抛异常）
     */
    protected void record(DeliveryCommand cmd) {
        if (cmd == null) {
            log.info("配送单未建 orderId= itemId= qty=；回补/退款由 P-30 承接");
            return;
        }
        log.info("配送单未建 orderId={} itemId={} qty={}；回补/退款由 P-30 承接（建单契约缺口 P-34）",
                cmd.orderId(), cmd.itemId(), cmd.qty());
    }
}
