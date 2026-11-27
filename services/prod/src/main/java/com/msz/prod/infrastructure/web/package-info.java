/**
 * 请求级 Web 适配：traceId 读取（只读不生成）等 servlet 薄适配。
 *
 * <p>写在这里的类只做「从容器对象取值 → 转交 {@code com.msz.common} 的口径方法」，
 * 不含业务判断、不产出信封（信封与错误码出口归 {@code controller/}）。</p>
 *
 * <p>依赖方向：{@code controller/} 不得 import 本包（07 号 G-04），故错误出口直接调用
 * {@link com.msz.common.web.TraceId}；本包面向 {@code infrastructure/} 内的 Filter 与出向客户端。</p>
 */
package com.msz.prod.infrastructure.web;