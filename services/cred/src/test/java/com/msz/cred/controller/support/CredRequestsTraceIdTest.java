package com.msz.cred.controller.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.web.TraceId;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * {@link CredRequests#traceId} traceId 读取（spec「统一信封、分页与错误码」）：有值原样透传，
 * 无值不生成新值（公共层口径 {@link TraceId#ABSENT} 空串）。
 */
class CredRequestsTraceIdTest {

    @Test
    void existingTraceIdIsReadVerbatim() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        request.addHeader(TraceId.HEADER_NAME, "5f2b9c1e-7a4d_4e8b.9a11");

        assertThat(CredRequests.traceId(request)).isEqualTo("5f2b9c1e-7a4d_4e8b.9a11");
    }

    @Test
    void missingTraceIdIsNotGenerated() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");

        String traceId = CredRequests.traceId(request);

        assertThat(traceId).isNotNull();
        assertThat(traceId).isEqualTo(TraceId.ABSENT);
        assertThat(traceId).isEmpty();
        // 只读不生成：同一请求连续读取结果恒为同一空值，不会出现新标识。
        assertThat(CredRequests.traceId(request)).isEqualTo(traceId);
    }

    @Test
    void blankOrMalformedTraceIdIsNotGenerated() {
        MockHttpServletRequest blank = new MockHttpServletRequest("GET", "/cred/merchants");
        blank.addHeader(TraceId.HEADER_NAME, "   ");
        MockHttpServletRequest malformed = new MockHttpServletRequest("GET", "/cred/merchants");
        malformed.addHeader(TraceId.HEADER_NAME, "bad id!");

        assertThat(CredRequests.traceId(blank)).isEqualTo(TraceId.ABSENT);
        assertThat(CredRequests.traceId(malformed)).isEqualTo(TraceId.ABSENT);
    }
}