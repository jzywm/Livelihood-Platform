/**
 * 出站适配：Redis / 存证 / 出向 HTTP 客户端等技术实现与请求级过滤器。
 *
 * <p>只被 {@code config/} 装配、被 {@code application/} 经 {@code application/port} 调用；
 * 请求级 {@code Filter} 按 07 号 §五 落本层（不新建 {@code interceptor/} 包）。</p>
 */
package com.msz.prod.infrastructure;