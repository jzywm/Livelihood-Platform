package com.msz.trade.testsupport;

import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型配送端口替身（任务 3.1 / Ruling 8）：断言「下单成功 → 建配送单出口被调用」，
 * 并返回「未建」（与生产桩一致，不阻断主流程）。
 */
public final class RecordingDeliveryPort implements DeliveryPort {

    private final List<DeliveryCommand> commands = new ArrayList<>();

    @Override
    public DeliveryResult createForOrder(DeliveryCommand cmd) {
        commands.add(cmd);
        return new DeliveryResult(false, "配送单未建（测试替身）");
    }

    /** 已记录的建单命令（按调用顺序）。 */
    public List<DeliveryCommand> commands() {
        return List.copyOf(commands);
    }
}