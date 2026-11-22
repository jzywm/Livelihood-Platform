/**
 * 入站适配：只做参数校验与统一信封包装，不写业务。
 *
 * <p>{@code @RestController} 的公有方法返回类型必须是 {@code Envelope<*View>} /
 * {@code PageResult<*View>} 或 {@code void}（07 号 G-14）；统一错误出口
 * {@code GlobalExceptionHandler}（{@code @RestControllerAdvice}）也在本包。</p>
 */
package com.msz.profile.controller;