/**
 * 出站适配：出向 HTTP 客户端、Redis 存储、鉴权过滤器等技术实现。
 *
 * <p>只被 {@code config/} 装配、被 {@code application/} 经 {@code application/port} 调用；
 * 请求级 {@code Filter} 按 07 号 §五 落本层（不新建 {@code interceptor/} 包）。
 * 本组只建包骨架，具体实现由后续任务补齐。</p>
 */
package com.msz.trade.infrastructure;