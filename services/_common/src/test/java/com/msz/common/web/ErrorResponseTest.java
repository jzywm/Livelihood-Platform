package com.msz.common.web;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 3.3 web 包错误响应构造：信封字段齐备、traceId 缺失留空、产出 JSON 可反序列化回 Envelope。
 */
class ErrorResponseTest {

    @Test
    @DisplayName("3.3: 错误信封含 code/message/data/traceId，可选 details 落 data")
    void ut_error_envelope_fields_complete() {
        Envelope<Object> plain = ErrorResponse.of(ErrorCode.STATUS_NOT_ALLOWED, "trace-9");
        assertThat(plain.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(plain.message()).isEqualTo("状态不允许该操作");
        assertThat(plain.data()).isNull();
        assertThat(plain.traceId()).isEqualTo("trace-9");
        assertThat(Instant.parse(plain.timestamp())).isNotNull();

        Envelope<Object> withDetails = ErrorResponse.of(ErrorCode.PARAM_RANGE, "trace-9", Map.of("field", "age"));
        assertThat(withDetails.data()).isEqualTo(Map.of("field", "age"));
        assertThat(withDetails.code()).isEqualTo(ErrorCode.PARAM_RANGE);
    }

    @Test
    @DisplayName("3.3: traceId 缺失时信封 traceId 留空且不拒绝")
    void ut_error_envelope_blank_trace_id() {
        Envelope<Object> missing = ErrorResponse.of(ErrorCode.INTERNAL_ERROR, null);
        assertThat(missing.traceId()).isEmpty();
        assertThat(missing.code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(missing.data()).isNull();

        assertThat(ErrorResponse.of(ErrorCode.INTERNAL_ERROR, "   ").traceId()).isEmpty();
    }

    @Test
    @DisplayName("3.3: 构造出的响应体 JSON 可反序列化为 Envelope（code/message/data/traceId 齐备）")
    @SuppressWarnings("unchecked")
    void ut_error_json_deserializable_into_envelope() throws Exception {
        String body = ErrorResponse.toJson(ErrorCode.CHANNEL_FAILED, "trace-json-1",
                Map.of("orderNo", "O-1", "note", "a\"b\nc"));

        Map<String, Object> node = (Map<String, Object>) new JsonReader(body).value();
        assertThat(node).containsOnlyKeys("code", "message", "data", "traceId", "timestamp");

        Envelope<Object> envelope = new Envelope<>(
                ((Number) node.get("code")).intValue(),
                (String) node.get("message"),
                node.get("data"),
                (String) node.get("traceId"),
                (String) node.get("timestamp"));
        assertThat(envelope.code()).isEqualTo(ErrorCode.CHANNEL_FAILED);
        assertThat(envelope.message()).isEqualTo(ErrorCode.message(ErrorCode.CHANNEL_FAILED));
        assertThat(envelope.traceId()).isEqualTo("trace-json-1");
        assertThat(envelope.timestamp()).isNotBlank();
        assertThat(Instant.parse(envelope.timestamp())).isNotNull();
        assertThat(envelope.data()).isEqualTo(Map.of("orderNo", "O-1", "note", "a\"b\nc"));

        Map<String, Object> empty = (Map<String, Object>) new JsonReader(
                ErrorResponse.toJson(ErrorCode.PARAM_MISSING, null, null)).value();
        assertThat(empty.get("data")).isNull();
        assertThat(empty.get("traceId")).isEqualTo("");
        assertThat(((Number) empty.get("code")).intValue()).isEqualTo(1001);
    }

    /**
     * 测试自用的最小 JSON 读取器：_common 不引入 JSON 依赖（禁改 pom），
     * 用它验证「构造出的响应体」确实能按通用 JSON 结构读回并映射成 Envelope。
     */
    private static final class JsonReader {

        private final String src;
        private int pos;

        JsonReader(String src) {
            this.src = src;
        }

        Object value() {
            skipWs();
            char c = src.charAt(pos);
            if (c == '{') {
                return object();
            }
            if (c == '"') {
                return string();
            }
            if (src.startsWith("true", pos)) {
                pos += 4;
                return Boolean.TRUE;
            }
            if (src.startsWith("false", pos)) {
                pos += 5;
                return Boolean.FALSE;
            }
            if (src.startsWith("null", pos)) {
                pos += 4;
                return null;
            }
            return number();
        }

        private Map<String, Object> object() {
            Map<String, Object> map = new LinkedHashMap<>();
            pos++;
            skipWs();
            if (src.charAt(pos) == '}') {
                pos++;
                return map;
            }
            while (true) {
                skipWs();
                String key = string();
                skipWs();
                pos++; // ':'
                map.put(key, value());
                skipWs();
                if (src.charAt(pos++) == '}') {
                    return map;
                }
            }
        }

        private String string() {
            StringBuilder sb = new StringBuilder();
            pos++; // '"'
            while (true) {
                char c = src.charAt(pos++);
                if (c == '"') {
                    return sb.toString();
                }
                if (c != '\\') {
                    sb.append(c);
                    continue;
                }
                char escaped = src.charAt(pos++);
                switch (escaped) {
                    case 'n' -> sb.append('\n');
                    case 'r' -> sb.append('\r');
                    case 't' -> sb.append('\t');
                    case 'b' -> sb.append('\b');
                    case 'f' -> sb.append('\f');
                    case 'u' -> {
                        sb.append((char) Integer.parseInt(src.substring(pos, pos + 4), 16));
                        pos += 4;
                    }
                    default -> sb.append(escaped);
                }
            }
        }

        private Long number() {
            int start = pos;
            while (pos < src.length() && "-+.eE0123456789".indexOf(src.charAt(pos)) >= 0) {
                pos++;
            }
            return Long.valueOf(src.substring(start, pos));
        }

        private void skipWs() {
            while (pos < src.length() && Character.isWhitespace(src.charAt(pos))) {
                pos++;
            }
        }
    }
}
