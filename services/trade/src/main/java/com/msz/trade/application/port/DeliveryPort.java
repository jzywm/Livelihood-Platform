package com.msz.trade.application.port;

/**
 * 建配送单出口端口（任务 4.3；design D9）。
 *
 * <p><b>为什么是端口</b>：{@code D26} 裁决 TRADE 下单后内部调 DELIVERY 建单，但
 * {@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces} 里<b>没有</b>
 * {@code internal/orders} 建单接口（契约缺口登记 {@code P-34}）。按「契约唯一可手改源」，
 * 代码不能比契约多一个接口，故本期注入桩实现 {@code infrastructure/client/NoopDeliveryPort}：
 * 只记日志、返回「未建」、<b>不阻断</b>下单主流程。</p>
 *
 * <p><b>回补/退款</b>：取消 / 退款链路的库存回补与资金回补尚未裁决（口径 {@code P-30}），
 * 由 {@code P-30} 承接；本端口不记录「已建单」或「已回补」。</p>
 *
 * <p><b>契约</b>：实现<b>永不抛异常</b>（含日志/参数异常），异常一律在实现内吞掉并记 ERROR/WARN，
 * 保证下单主流程不被配送故障阻断。DELIVERY 补齐建单契约后替换本端口的 Bean 即可。</p>
 */
public interface DeliveryPort {

    /**
     * 为订单创建配送单（本期只记录「未建」）。
     *
     * @param cmd 建单命令（订单号 + 商品号 + 数量）
     * @return 建单结果（{@code created=false} 表示未建、{@code reason} 为可辨识原因）
     */
    DeliveryResult createForOrder(DeliveryCommand cmd);
}
