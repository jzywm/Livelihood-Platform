package com.msz.trade.application.port;

/**
 * 分账出口端口（任务 4.3；design D10）。
 *
 * <p><b>为什么是端口</b>：SETTLE 服务已随裁剪移除，{@code POST /settle/split/execute} 没有接收方。
 * 本期注入桩实现 {@code infrastructure/client/NoopSplitPort}：只记日志、返回「未执行」、
 * <b>不阻断</b>验收主流程；验收后 {@code GET /trade/orders/{orderId}} 的 {@code split} 字段按契约
 * 形状回 {@code status=PENDING} + 可计算的 {@code goodsAmount} / {@code feeAmount}（design D10）。</p>
 *
 * <p><b>回补/退款</b>：取消释放托管与库存回补尚未裁决（口径 {@code P-30}），由 {@code P-30}
 * 承接；本端口不记录「已回补」，桩实现也只在日志里写「回补/退款由 P-30 承接」。</p>
 *
 * <p><b>契约</b>：实现<b>永不抛异常</b>（含日志/参数异常），异常一律在实现内吞掉并记 ERROR/WARN，
 * 保证验收主流程不被分账故障阻断。真实 SETTLE 适配器落地时替换本端口的 Bean 即可（design D10
 * 「端口化就是为了让降级只改一个适配器」）。</p>
 */
public interface SplitPort {

    /**
     * 执行（或记录「未执行」）一笔分账。
     *
     * @param cmd 分账命令（订单号 + 货款 + 平台服务费）
     * @return 分账结果（{@code executed=false} 表示未执行、{@code reason} 为可辨识原因）
     */
    SplitResult execute(SplitCommand cmd);
}
