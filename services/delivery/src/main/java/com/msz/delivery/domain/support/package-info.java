/**
 * 领域支撑：领域异常（{@code DeliveryBusinessException}）与领域内共用的小类型。
 *
 * <p>业务拒绝只在这里抛：异常携带业务码与可选的 3007 {@code reason}，由
 * {@code controller/GlobalExceptionHandler} 统一翻译成 {@code Envelope}（R4/R14）。</p>
 */
package com.msz.delivery.domain.support;