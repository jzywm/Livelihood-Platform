/**
 * 出向客户端实现：CRED（{@link com.msz.prod.infrastructure.client.CredClient}）与 AICORE
 * （{@link com.msz.prod.infrastructure.client.AicoreClient}）两个 {@code RestClient} 实现，
 * 分别实现 {@code application/port} 的 {@code CreditReadPort} / {@code AiReviewPort}。
 *
 * <p><b>依赖方向</b>：只被 {@code config/OutboundClientConfiguration} 装配；{@code application/}
 * 只面向端口编程，不感知 HTTP 头、超时与路径（07 号 §二）。</p>
 *
 * <p><b>桩的边界</b>：两个生产实现都标 {@code @Profile("!stub")}，{@code src/stub/java} 下的
 * {@code Stub*Client} 标 {@code @Profile("stub")}，二者互斥；默认构建不编译桩源集，产物零命中
 * （design D6 / 任务 10.4）。</p>
 */
package com.msz.prod.infrastructure.client;