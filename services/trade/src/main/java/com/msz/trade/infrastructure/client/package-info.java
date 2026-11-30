/**
 * 出向客户端实现：三个跨域客户端与两个桩，分别实现 {@code application/port} 的端口。
 *
 * <ul>
 *   <li>{@code ProdItemClient} → {@code ProdItemPort}（PROD 商品读，fail-closed 3006 / 5002）；</li>
 *   <li>{@code CredScoreClient} → {@code CredScorePort}（CRED 评分事件，best-effort）；</li>
 *   <li>{@code ProfileEventClient} → {@code ProfileEventPort}（PROFILE 行为事件，best-effort）；</li>
 *   <li>{@code NoopSplitPort} → {@code SplitPort}（分账桩，只记「分账未执行」）；</li>
 *   <li>{@code NoopDeliveryPort} → {@code DeliveryPort}（建配送单桩，只记「配送单未建」）。</li>
 * </ul>
 *
 * <p><b>依赖方向</b>（07 号 G-05 / G-06）：本包只被 {@code config/TradeOutboundConfiguration}
 * 装配，{@code application/} 不感知 {@code RestClient}、HTTP 头与超时。两个桩标
 * {@code @ConditionalOnMissingBean} 的可替换位，后续补 DELIVERY / SETTLE 契约时只换适配器、
 * 不改主流程（design D9 / D10）。</p>
 */
package com.msz.trade.infrastructure.client;
