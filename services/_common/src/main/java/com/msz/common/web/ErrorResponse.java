package com.msz.common.web;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;

import java.time.Instant;
import java.util.Map;

/**
 * 统一错误响应构造（tasks 3.3 / design D6：共享构造，不共享 handler 类）。
 *
 * <p>servlet 侧（acc）与 reactive 侧（gateway）各自保留 handler 接口实现，但只允许通过本构造
 * 产出响应体：入参为业务码 + traceId + 可选 details，出参为公共信封结构 {@link Envelope}
 * 或其 JSON 文本。</p>
 *
 * <p>纯 Java 构造：不引用 spring-web / webflux / servlet 类型，也不依赖 Jackson——调用方已取到的
 * traceId 直接入参，序列化口径见 {@link #toJson(int, String, Map)}。traceId 缺失时信封留空，
 * 不生成、不拒绝。</p>
 */
public final class ErrorResponse {

    private ErrorResponse() {
    }

    /** 无 details 的错误信封（data=null）。 */
    public static Envelope<Object> of(int code, String traceId) {
        return of(code, traceId, null);
    }

    /**
     * 带可选 details 的错误信封：details 落 data 字段（null 或空 Map 时 data=null）。
     *
     * <p>message 取 {@link ErrorCode#message(int)} 的默认文案；traceId 缺失/不合法时留空串。</p>
     */
    public static Envelope<Object> of(int code, String traceId, Map<String, String> details) {
        String message = ErrorCode.message(code);
        String resolvedTraceId = TraceId.read(traceId);
        if (details == null || details.isEmpty()) {
            return Envelope.fail(code, message, resolvedTraceId);
        }
        return new Envelope<>(code, message, Map.copyOf(details), resolvedTraceId, Instant.now().toString());
    }

    /**
     * 信封 JSON（键序与 Envelope 组件一致：code/message/data/traceId/timestamp）。
     *
     * <p>data 只承载 details 的扁平字符串对象（无 details 时为 null），因此无需引入 JSON 依赖：
     * 两侧 handler 可直接把返回值写入响应体，与 Envelope 结构一一对应。</p>
     */
    public static String toJson(int code, String traceId, Map<String, String> details) {
        return toJson(of(code, traceId, details));
    }

    /** 把错误信封写成 JSON 文本（data 必须为 Map 或 null）。 */
    public static String toJson(Envelope<?> envelope) {
        return "{\"code\":" + envelope.code()
                + ",\"message\":" + quote(envelope.message())
                + ",\"data\":" + dataJson(envelope.data())
                + ",\"traceId\":" + quote(envelope.traceId())
                + ",\"timestamp\":" + quote(envelope.timestamp())
                + "}";
    }

    private static String dataJson(Object data) {
        if (data == null) {
            return "null";
        }
        if (!(data instanceof Map<?, ?> map)) {
            throw new IllegalArgumentException(
                    "信封 data 仅支持 Map<String,String> 或 null，实际类型: " + data.getClass().getName());
        }
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (!first) {
                sb.append(',');
            }
            first = false;
            sb.append(quote(String.valueOf(entry.getKey()))).append(':').append(quote(stringValue(entry.getValue())));
        }
        return sb.append('}').toString();
    }

    private static String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static String quote(String raw) {
        if (raw == null) {
            return "null";
        }
        StringBuilder sb = new StringBuilder(raw.length() + 2).append('"');
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        return sb.append('"').toString();
    }
}
