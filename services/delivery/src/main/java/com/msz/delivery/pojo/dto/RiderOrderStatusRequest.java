package com.msz.delivery.pojo.dto;

import jakarta.validation.constraints.NotBlank;

/**
 * 骑手取货/送达上报入参（契约 {@code RiderOrderStatusRequest}，
 * {@code services/delivery/docs/openapi.yaml} → {@code POST /delivery/rider/orders/{orderId}/status}）。
 *
 * <p><b>为什么 {@code action} 是 {@code String} 而不是枚举</b>：契约把非法动作的语义定为
 * {@code 422 + 3007} 且 {@code data.reason=STATUS_NOT_ALLOWED}（与「非 {@code DELIVERING}」同一口径）；
 * 若声明成 Java 枚举，Jackson 会在反序列化阶段抛 {@code HttpMessageNotReadableException}，
 * 被 {@code GlobalExceptionHandler} 翻成 {@code 400 + 1001}，与契约不符。故本类只做「非空」校验，
 * 取值合法性由用例层判定。</p>
 *
 * <p>缺 {@code action} → {@code 400 + 1001}（由 {@code @Valid} 交统一错误出口）。</p>
 *
 * <p>本类只有访问器（record 派生），无业务方法（07 号 G-08）；类名以 {@code Request} 结尾（G-10）。</p>
 *
 * @param action 上报动作：{@code PICKUP} 已取货 / {@code DELIVERED} 已送达（契约 {@code RiderStatusAction}）
 */
public record RiderOrderStatusRequest(@NotBlank String action) {
}