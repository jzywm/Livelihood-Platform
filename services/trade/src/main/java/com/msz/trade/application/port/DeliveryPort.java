package com.msz.trade.application.port;

/**
 * 建配送单出口端口（design D3 / 口径 C-20）。
 *
 * <p><b>被调契约</b>：{@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces} →
 * {@code POST /delivery/internal/orders}（服务端间直连、不经网关）：
 * 鉴权 {@code X-Internal-Token}（TRADE 出向取 {@code TRADE_INTERNAL_TOKEN}，与 DELIVERY 入向的
 * {@code DELIVERY_INTERNAL_TOKEN} 同值）、请求头 {@code Idempotency-Key: trade-delivery:<orderId>}
 * （固定值，重放返回首次配送单）、{@code tradeOrderId} 唯一索引 {@code uk_trade_order} 作第二道幂等保险。</p>
 *
 * <p><b>触发条件（design D3）</b>：下单成功（订单已落库、托管已冻结）<b>且</b>取货点三字段齐备
 * <b>且</b>收货坐标成对存在——三者缺一，调用方<b>不发起</b>本端口调用（见
 * {@code application/order/OrderDeliveryWiring}）。</p>
 *
 * <p><b>契约</b>：实现<b>永不抛异常</b>（含日志/参数异常）：5xx / 读超时 / 连接失败 / 响应不可解析
 * 一律在自己的实现里吞掉、记 WARN，并返回 {@link DeliveryResult#notCreated(String)}。
 * 主流程据此保证「配送故障不阻断下单、不回滚订单与托管、不重试」（design D3 / spec「DELIVERY 不可用」）。</p>
 *
 * <p>唯一生产实现：{@code infrastructure/client/HttpDeliveryPort}，由
 * {@code config/TradeOutboundConfiguration} 装配；应用层只面向本端口，不感知 {@code RestClient}、
 * 路径、超时与请求头（07 号 G-05）。</p>
 */
public interface DeliveryPort {

    /**
     * 为订单创建配送单。
     *
     * @param cmd 建单命令（订单号 + 买家 + 商户 + 骑手 + 取货点 + 收货点 + 商品清单）
     * @return 建单结果（{@code created=false} 表示未建、{@code reason} 为可辨识原因；<b>永不抛异常</b>）
     */
    DeliveryResult createForOrder(DeliveryCommand cmd);
}