/**
 * 出向客户端实现：五个跨域客户端与两个桩，分别实现 {@code application/port} 的端口。
 *
 * <ul>
 *   <li>{@code ProdItemClient} → {@code ProdItemPort}（PROD 商品读，fail-closed 3006 / 5002）；</li>
 *   <li>{@code SellerAccountClient} → {@code SellerAccountPort}（PROD 卖家账户权威映射，fail-closed 5002）；</li>
 *   <li>{@code SupplierPickupClient} → {@code SupplierPickupPort}（PROD 取货点内部读，best-effort 折 null）；</li>
 *   <li>{@code CredScoreClient} → {@code CredScorePort}（CRED 评分事件，best-effort）；</li>
 *   <li>{@code ProfileEventClient} → {@code ProfileEventPort}（PROFILE 行为事件，best-effort）；</li>
 *   <li>{@code HttpDeliveryPort} → {@code DeliveryPort}（DELIVERY 内部建单，best-effort 不阻断下单）；</li>
 *   <li>{@code NoopSplitPort} → {@code SplitPort}（分账桩，只记「分账未执行」）。</li>
 * </ul>
 *
 * <p><b>依赖方向</b>（07 号 G-05 / G-06）：本包只被 {@code config/TradeOutboundConfiguration}
 * 装配，{@code application/} 不感知 {@code RestClient}、HTTP 头与超时。分账仍是桩（SETTLE 无接收方），
 * 标 {@code @ConditionalOnMissingBean} 的可替换位；DELIVERY 建单已由真实适配器替换（design D3）。</p>
 */
package com.msz.trade.infrastructure.client;
