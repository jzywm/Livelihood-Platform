package com.msz.trade.application.port;

/**
 * PROFILE 行为事件上报端口（任务 5.3；design D11 的 PROFILE 行；联调口径 C-14 / {@code P-29}）。
 *
 * <p><b>被调契约</b>：{@code POST /profile/internal/events}（服务端间直连、内部 Token；
 * 网关命中 {@code /api/v1/profile/internal/**} 恒 {@code 404 + 3006}）。报文只接受
 * {@code accountId} / {@code eventId} / {@code eventType} / {@code topicKey} / {@code objectId} /
 * {@code ts} 六个字段，<b>{@code additionalProperties: false}</b>，且 {@code eventId} 是幂等键。</p>
 *
 * <p><b>失败语义 = best-effort</b>（design D11 / spec「上报失败不阻断」）：实现<b>捕获全部异常</b>、
 * 记 WARN 日志、<b>绝不向上抛</b>——埋点失败不得影响下单 / 支付 / 验收（口径 {@code P-29}）。</p>
 *
 * <p><b>幂等键</b>：{@code bizId} 原样作为 {@code eventId}；调用方在「下单 / 支付 / 验收」三处
 * 各取业务单号（订单号），因此三条事件的幂等键天然不同（spec「三条事件各上报一次」）。</p>
 *
 * <p>实现落 {@code infrastructure/client/ProfileEventClient}，由 {@code config/} 装配。</p>
 */
public interface ProfileEventPort {

    /**
     * 上报一条交易行为事件（best-effort，永不抛异常）。
     *
     * @param cmd 行为事件命令（{@code bizId} 即 {@code eventId} 幂等键）
     */
    void publish(ProfileEventCommand cmd);
}
