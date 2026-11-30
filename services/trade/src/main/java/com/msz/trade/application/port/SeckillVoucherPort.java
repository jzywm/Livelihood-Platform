package com.msz.trade.application.port;

/**
 * 秒杀凭证核销端口（任务 8.2；design D6 裁决 {@code D-A}；联调口径 C-18）。
 *
 * <p><b>被调契约</b>：PROD 内部核销接口
 * {@code POST /prod/internal/seckill/vouchers/{voucher}/consume}（服务端间直连、不经网关，
 * {@code X-Internal-Token} 鉴权）。凭证载体是 PROD 侧的 Redis Hash，一次性由 PROD 的
 * 单条 Lua {@code HMGET}+{@code DEL} 保证（{@code GETDEL} 语义），<b>TRADE 不维护已用集合</b>
 * ——本端口只负责「把凭证交给 PROD 原子取走」，不在本域落任何已核销状态。</p>
 *
 * <h2>失败语义（Ruling 5 / design D11）</h2>
 * <ul>
 *   <li><b>业务性失败</b>（凭证不存在 / 已核销 / 已过期 / 与下单 {@code itemId} 不匹配）→
 *       {@code 422 + 3007}；期限只有 900s（PROD 凭证 TTL），凭证不存在即视为过期或已用，
 *       TRADE <b>不</b>自建过期判定；</li>
 *   <li><b>依赖不可用</b>（连不上 / 读超时 / {@code 5xx} / 内部凭据错 / 响应不可信）→
 *       {@code 504 + 5002}（fail-closed：宁可拒绝这一单，也不能把未核销的凭证当成已核销）；</li>
 *   <li><b>一次性</b>由 PROD 的原子取删保证；失败即表示该凭证已被消费或无效，调用方不得重试同一凭证。</li>
 * </ul>
 *
 * <p><b>降级（8.3）不适用</b>：PROD 已承接 8.1（C-18 已落地），故本端口保持「真实核销 + 三性校验」，
 * 不走「只校验 itemId + TTL 兜底」的降级路径。</p>
 *
 * <p>实现落 {@code infrastructure/client/SeckillVoucherClient}，由
 * {@code config/TradeOutboundConfiguration} 装配。</p>
 */
public interface SeckillVoucherPort {

    /**
     * 核销一张秒杀凭证（PROD 侧一次性原子取删）。
     *
     * @param command 核销命令（凭证号）
     * @return 核销结果（{@code actId} / {@code itemId} / {@code quantity}）
     * @throws com.msz.trade.domain.support.TradeBusinessException 业务性失败 3007 / 依赖失败 5002
     */
    SeckillVoucherResult consume(SeckillVoucherCommand command);
}