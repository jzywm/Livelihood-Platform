package com.msz.acc.infrastructure.web;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * TraceIds 单测：读取口径收敛到 {@link TraceId#read(String)}（design D5：网关生成、服务只读取）。
 * 请求头存在且合法 → 原样沿用；缺失/空白/不合法 → 空串，**不生成 UUID**。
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
    @DisplayName("X-Request-Id 空白时返回空串（不生成 UUID）")
    void ut_blankHeaderIsAbsent() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getHeader(TraceIds.REQUEST_ID_HEADER)).thenReturn("   ");
        assertThat(TraceIds.of(request)).isEmpty();
    }

    @Test
    @DisplayName("request 为 null 时返回空串（不生成 UUID）")
    void ut_nullRequestIsAbsent() {
        assertThat(TraceIds.of(null)).isEmpty();
    }

    @Test
    @DisplayName("X-Request-Id 不合法（非法字符 / 超长）时返回空串")
    void ut_illegalHeaderIsAbsent() {
        HttpServletRequest illegalChar = mock(HttpServletRequest.class);
        when(illegalChar.getHeader(TraceIds.REQUEST_ID_HEADER)).thenReturn("trace abc!");
        assertThat(TraceIds.of(illegalChar)).isEmpty();

        HttpServletRequest tooLong = mock(HttpServletRequest.class);
        when(tooLong.getHeader(TraceIds.REQUEST_ID_HEADER)).thenReturn("a".repeat(65));
        assertThat(TraceIds.of(tooLong)).isEmpty();
    }
}
