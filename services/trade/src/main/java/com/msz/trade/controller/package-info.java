/**
 * 入站适配：只做参数绑定与统一信封包装，不写业务逻辑。
 *
 * <p>{@code @RestController} 的公有方法返回类型必须是 {@code Envelope<*View>} /
 * {@code PageResult<*View>} 或 {@code void}（07 号 G-14）；统一错误出口
 * {@code GlobalExceptionHandler}（{@code @RestControllerAdvice}）也落本包（design D14）。
 * 本组只保留 {@link com.msz.trade.controller.HealthController}，业务控制器由后续任务补齐。</p>
 */
package com.msz.trade.controller;