package com.msz.trade.testsupport;

import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型配送端口替身（任务 3.1 / 3.4 / Ruling 8）：断言「下单成功 → 建配送单出口被调用」。
 *
 * <p><b>两种模式</b>：</p>
 * <ul>
 *   <li>默认 {@link #RecordingDeliveryPort()}：恒返回「未建」（{@code created=false}，
 *       与 delay / 5xx / 超时后的生产适配器语义一致），用于「跳过建单」类断言；</li>
 *   <li>{@link #RecordingDeliveryPort(String)}：恒返回「已建」+ 指定配送单号，用于验证
 *       {@code delivery_order_id} 写回与详情回显。</li>
 * </ul>
 */
public final class RecordingDeliveryPort implements DeliveryPort {

    private final List<DeliveryCommand> commands = new ArrayList<>();

    private final String createdDeliveryOrderId;

    /** 恒返回「未建」的替身。 */
    public RecordingDeliveryPort() {
        this(null);
    }

    /**
     * @param createdDeliveryOrderId 配送单号；非空则返回「已建」，{@code null} 则返回「未建」
     */
    public RecordingDeliveryPort(String createdDeliveryOrderId) {
        this.createdDeliveryOrderId = createdDeliveryOrderId;
    }

    @Override
    public DeliveryResult createForOrder(DeliveryCommand cmd) {
        commands.add(cmd);
        if (createdDeliveryOrderId == null) {
            return DeliveryResult.notCreated("配送单未建（测试替身）");
        }
        return DeliveryResult.created(createdDeliveryOrderId);
    }

    /** 已记录的建单命令（按调用顺序）。 */
    public List<DeliveryCommand> commands() {
        return List.copyOf(commands);
    }
}