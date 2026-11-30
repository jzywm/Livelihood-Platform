/**
 * 出向端口：跨域能力的抽象（PROD 商品读、CRED 评分事件、PROFILE 行为事件、分账、建配送单）。
 *
 * <p><b>依赖方向</b>（07 号 G-05）：{@code application/} 只面向本包编程，不感知
 * {@code RestClient} / HTTP 头 / 超时；实现落 {@code infrastructure/client/}，由 {@code config/}
 * 装配。命令与结果类型作为端口契约的一部分随端口放在本包（与 prod {@code application/port}
 * 的 {@code CreditProfile} 同构），不落 {@code pojo/}——它们不在 {@code Envelope} 响应位，
 * 也不是 {@code @RequestBody}。</p>
 *
 * <p>失败语义（design D11）：PROD 商品读 fail-closed（3006 / 5002）；CRED、PROFILE、分账、
 * 建配送单均 best-effort，实现不得向上抛异常。</p>
 */
package com.msz.trade.application.port;
