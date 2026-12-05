package com.msz.trade.application.port;

/**
 * 建配送单结果（{@link DeliveryPort#createForOrder(DeliveryCommand)} 的返回值；design D3 / D4）。
 *
 * <p><b>两态</b>：</p>
 * <ul>
 *   <li>{@code created=true} → {@code deliveryOrderId} 是 DELIVERY 返回的配送单号（{@code D-} 前缀），
 *       调用方据此写回 {@code order.delivery_order_id}；</li>
 *   <li>{@code created=false} → {@code deliveryOrderId} 必为 {@code null}，{@code reason} 是给日志与
 *       排查看的可辨识文本（含「配送单未建」与具体原因：5xx / 读超时 / 连接失败 / 响应不可解析 /
 *       命令不完整）。</li>
 * </ul>
 *
 * <p><b>为什么失败不是异常</b>：建单是下单事务提交后的旁路（同 {@code ProfileEventPort} 的口径），
 * 失败 MUST NOT 回滚订单与托管、MUST NOT 重试（design D3），因此端口把失败表达成返回值而不是异常，
 * 主流程不可能因为配送失败而抛错。<b>不伪造配送单号</b>：失败时该字段恒 {@code null}，
 * 不用交易单号或空串占位（{@code P-61} 的硬约束）。</p>
 *
 * @param created         是否已实际创建配送单
 * @param deliveryOrderId 配送单号（{@code created=false} 时恒 {@code null}）
 * @param reason          未建 / 失败原因（可辨识文本，不对外暴露为业务错误；{@code created=true} 时为 {@code null}）
 */
public record DeliveryResult(boolean created, String deliveryOrderId, String reason) {

    /**
     * 未建单结果（{@code deliveryOrderId} 恒 {@code null}）。
     *
     * @param reason 可辨识原因（含「配送单未建」字样）
     * @return 未建单结果
     */
    public static DeliveryResult notCreated(String reason) {
        return new DeliveryResult(false, null, reason);
    }

    /**
     * 已建单结果。
     *
     * @param deliveryOrderId 配送单号（非空白）
     * @return 已建单结果
     */
    public static DeliveryResult created(String deliveryOrderId) {
        return new DeliveryResult(true, deliveryOrderId, null);
    }
}