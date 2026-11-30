/**
 * 入向鉴权过滤器（design D12 / Ruling 7）：{@code /trade/**} 缺 {@code X-User-Id} → 401 + 2001（fail-closed）。
 *
 * <p>只做身份解析与属性写入，不做业务规则判定（07 号 §2.3「拦截器禁止放入业务规则」）；
 * 写操作的「本人」判定在 {@code application/order/OrderCommandService}。</p>
 */
package com.msz.trade.infrastructure.auth;