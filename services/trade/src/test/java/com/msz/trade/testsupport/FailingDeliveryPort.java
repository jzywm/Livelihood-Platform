package com.msz.trade.testsupport;

import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;

/**
 * 「建配送单即抛异常」的端口替身（父 agent Ruling 6 / 任务 4.3）。
 *
 * <p><b>归属</b>：W3 组只交付替身本身；「桩异常时下单仍返回成功」的端到端断言属 W4
 * （下单接口尚未落地），届时把本类注册成 {@code DeliveryPort} Bean 即可验证主流程不被阻断。</p>
 */
public class FailingDeliveryPort implements DeliveryPort {

    @Override
    public DeliveryResult createForOrder(DeliveryCommand cmd) {
        throw new IllegalStateException("FailingDeliveryPort：模拟配送端口异常（W4 端到端替身）");
    }
}
