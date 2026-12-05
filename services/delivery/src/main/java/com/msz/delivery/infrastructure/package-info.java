/**
 * 技术实现层：端口实现、缓存/Redis、外部调用、Servlet {@code Filter} 等横切实现
 * （07 号 §1.2、§5 第 5 条）。
 *
 * <p>本层实现 {@code application/port} 的契约，可依赖 {@code repository} 与 {@code config}；
 * 反向要求：{@code application} 不得 import 本层（G-05）。</p>
 */
package com.msz.delivery.infrastructure;