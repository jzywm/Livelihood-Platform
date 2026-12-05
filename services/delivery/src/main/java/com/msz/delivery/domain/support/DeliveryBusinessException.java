package com.msz.delivery.domain.support;

import com.msz.common.api.ErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;

/**
 * 业务拒绝异常：后续组只抛本类，{@code controller/GlobalExceptionHandler} 统一翻译成
 * {@code Envelope}（HTTP 状态由业务码决定）。
 *
 * <p><b>为什么带 {@code reason}</b>：契约把「状态不允许 / 围栏失败 / 位置不可见」收在同一个
 * 3007 下，靠 {@code data.reason} 区分（{@code DeliveryErrorDetail}）；把 reason 随异常上抛，
 * handler 才能在不写业务分支的前提下产出契约要求的响应体。</p>
 *
 * <p><b>message 只进日志</b>：响应体的 {@code message} 一律取 {@link ErrorCode#message(int)} 的
 * 平台口径，避免内部措辞（可能含订单号/账号）泄漏给调用方。</p>
 *
 * <p><b>码值来源</b>：请用 {@code com.msz.delivery.domain.model.DeliveryErrorCode} 的常量，
 * 不要写字面量。</p>
 */
public class DeliveryBusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    /** 平台业务码（1001 / 2002 / 2004 / 3006 / 3007 / 3008 / 5002 …）。 */
    private final int code;

    /** 3007 的细分原因；其余码为 {@code null}（响应体 {@code data} 为 {@code null}）。 */
    private final DeliveryErrorReason reason;

    /** 只带业务码：message 取平台默认文案，{@code data} 为 {@code null}。 */
    public DeliveryBusinessException(int code) {
        this(code, null);
    }

    /** 带业务码与 3007 原因：message 仍取平台默认文案。 */
    public DeliveryBusinessException(int code, DeliveryErrorReason reason) {
        this(code, reason, ErrorCode.message(code));
    }

    /** 带自定义日志文案（不进入响应体）；{@code reason} 可为 {@code null}。 */
    public DeliveryBusinessException(int code, DeliveryErrorReason reason, String message) {
        super(message);
        this.code = code;
        this.reason = reason;
    }

    /** 平台业务码。 */
    public int code() {
        return code;
    }

    /** 3007 的细分原因；非 3007 或未细分为 {@code null}。 */
    public DeliveryErrorReason reason() {
        return reason;
    }

    /** 便捷构造：只给码。 */
    public static DeliveryBusinessException of(int code) {
        return new DeliveryBusinessException(code);
    }

    /** 便捷构造：3007 + 原因。 */
    public static DeliveryBusinessException of(int code, DeliveryErrorReason reason) {
        return new DeliveryBusinessException(code, reason);
    }
}