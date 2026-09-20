package com.msz.acc.infrastructure.web;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * TraceIds 单测：X-Request-Id 优先，否则 UUID（traceId 全链路规范，PDD §8.5.1）。
 */
class TraceIdsTest {

    @Test
    @DisplayName("X-Request-Id 存在时原样返回")
    void ut_requestIdHeaderReturned() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getHeader(TraceIds.REQUEST_ID_HEADER)).thenReturn("trace-abc-123");
        assertThat(TraceIds.of(request)).isEqualTo("trace-abc-123");
    }

    @Test
    @DisplayName("X-Request-Id 空白时生成 UUID")
    void ut_blankHeaderFallsBackToUuid() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getHeader(TraceIds.REQUEST_ID_HEADER)).thenReturn("   ");
        assertThat(TraceIds.of(request)).matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    }

    @Test
    @DisplayName("request 为 null 时生成 UUID")
    void ut_nullRequestFallsBackToUuid() {
        assertThat(TraceIds.of(null)).matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    }
}
