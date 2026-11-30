package com.msz.trade.testsupport;

import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SplitResult;

/**
 * 「分账执行即抛异常」的端口替身（父 agent Ruling 6 / 任务 4.3）。
 *
 * <p><b>归属</b>：W3 组只交付替身本身；「桩异常时下单 / 验收仍返回成功」的端到端断言属 W4 / W5
 * （下单 / 验收接口尚未落地），届时把本类注册成 {@code SplitPort} Bean 即可验证主流程不被阻断。</p>
 *
 * <p>本组用例不使用它（没有调用方），故不加 {@code @Component}——避免影响现有 Spring 上下文。</p>
 */
public class FailingSplitPort implements SplitPort {

    @Override
    public SplitResult execute(SplitCommand cmd) {
        throw new IllegalStateException("FailingSplitPort：模拟分账端口异常（W4/W5 端到端替身）");
    }
}
