package com.msz.trade.pojo.dto;

import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * {@code POST /trade/orders/{orderId}/accept} 请求体（openapi {@code AcceptRequest}）。
 *
 * <p><b>为什么 {@code result} 不加 Bean Validation</b>：契约对枚举非法要求 {@code 1003}
 * （{@code PARAM_RANGE}），而 Bean Validation 失败会被统一映射成 {@code 1002}。故三值校验放在
 * {@code OrderCommandService#requireAcceptResult}，走 {@code 1003}；缺失仍按 {@code 1001}。
 * 本类只承载形状（字段与契约逐项对齐），不含业务方法（07 号 G-08）。</p>
 *
 * <p><b>{@code evidenceKeys}</b> 属拒收证据（OSS 对象键）。本期 {@code order_event} 只有
 * {@code note varchar(255)}、没有证据列，且加列不在本组写域，故只接收、记条数日志，不落库
 * （不得伪造成「证据已保存」）。</p>
 *
 * @param result       验收结果（{@code ACCEPTED} / {@code PARTIAL_REJECT} / {@code FULL_REJECT}）
 * @param evidenceKeys 证据附件 OSS 对象键（可选）
 * @param note         验收说明（可选，契约 maxLength 500；写事件时按列宽 255 截断）
 */
public record AcceptBody(
        String result,
        List<String> evidenceKeys,
        @Size(max = 500, message = "note 超长（≤500）") String note) {
}