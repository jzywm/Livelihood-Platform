package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.prod.pojo.vo.HealthView;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * {@code /health} 的读取层口径：统一信封 + 服务标识 + traceId 只读不生成（design D14）。
 */
class HealthControllerTest {

    private final HealthController controller = new HealthController();

    @Test
    void healthReturnsSuccessEnvelopeWithProdIdentity() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "trace-prod-0001");

        Envelope<HealthView> envelope = controller.health(request);

        assertThat(envelope.code()).isZero();
        assertThat(envelope.message()).isEqualTo(ErrorCode.message(ErrorCode.OK));
        assertThat(envelope.data()).isEqualTo(new HealthView("prod", "ok"));
        assertThat(envelope.traceId()).isEqualTo("trace-prod-0001");
        assertThat(envelope.timestamp()).isNotBlank();
    }

    @Test
    void healthLeavesTraceIdEmptyWhenHeaderAbsentOrIllegal() {
        Envelope<HealthView> absent = controller.health(new MockHttpServletRequest());

        MockHttpServletRequest illegalRequest = new MockHttpServletRequest();
        illegalRequest.addHeader("X-Request-Id", "bad trace id");
        Envelope<HealthView> illegal = controller.health(illegalRequest);

        assertThat(absent.traceId()).isEmpty();
        assertThat(illegal.traceId()).isEmpty();
        assertThat(absent.code()).isZero();
        assertThat(illegal.code()).isZero();
    }
}