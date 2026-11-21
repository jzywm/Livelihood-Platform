package com.msz.common.web;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/**
 * 3.3 web 包 traceId 读取与透传约定：已有则沿用、缺失返回空串（不拒绝请求、不生成、不抛异常）。
 */
class TraceIdTest {

    @Test
    @DisplayName("3.3: 已有 X-Request-Id 原样沿用，不重新生成")
    void ut_trace_id_keeps_existing_header() {
        String incoming = "7f3a2b1c-9d8e-4f0a-8b7c-6d5e4f3a2b1c";

        assertThat(TraceId.HEADER_NAME).isEqualTo("X-Request-Id");
        assertThat(TraceId.read(incoming)).isEqualTo(incoming);
        assertThat(TraceId.isPresent(incoming)).isTrue();
        assertThat(TraceId.propagate(incoming)).isEqualTo(incoming);
        assertThat(TraceId.read("trace_abc.123")).isEqualTo("trace_abc.123");
    }

    @Test
    @DisplayName("3.3: 缺失/空白/不合法时返回空串，不拒绝请求也不抛异常")
    void ut_trace_id_absent_returns_blank() {
        assertThat(TraceId.read(null)).isEmpty();
        assertThat(TraceId.read("")).isEmpty();
        assertThat(TraceId.read("   ")).isEmpty();
        assertThat(TraceId.read("bad id with space")).isEmpty();
        assertThat(TraceId.read("x".repeat(65))).isEmpty();

        assertThat(TraceId.isPresent(null)).isFalse();
        assertThat(TraceId.propagate(null)).isEmpty();
        assertThat(TraceId.ABSENT).isEmpty();
        assertThatCode(() -> TraceId.read(null)).doesNotThrowAnyException();
    }
}
