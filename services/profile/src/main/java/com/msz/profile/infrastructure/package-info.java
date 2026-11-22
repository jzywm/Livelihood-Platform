/**
 * 出站适配：redis / crypto / auth / gateway / web 等技术与外部依赖实现。
 *
 * <p>只被 {@code config/} 装配、被 {@code application/} 经 {@code application/port} 调用；
 * 请求级 {@code Filter} 按 07 号 §五 落本层（不新建 {@code interceptor/} 包）。</p>
 */
package com.msz.profile.infrastructure;