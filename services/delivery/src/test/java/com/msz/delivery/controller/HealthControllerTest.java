package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.Envelope;
import com.msz.delivery.pojo.vo.HealthView;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** 任务 2.2 验收：既有 {@code GET /health} 改走统一 {@code Envelope}，并透传 traceId。 */
class HealthControllerTest {

    private final HealthController controller = new HealthController();

    @Test
    @DisplayName("健康检查返回 Envelope<HealthView>，code=0 且 data 字段不变")
    void healthReturnsEnvelopeWithHealthView() {
        Envelope<HealthView> envelope = controller.health(new MockHttpServletRequest());

        assertThat(envelope.code()).isZero();
        assertThat(envelope.message()).isEqualTo("成功");
        assertThat(envelope.data()).isEqualTo(new HealthView("delivery", "ok"));
        assertThat(envelope.traceId()).isEmpty();
    }

    @Test
    @DisplayName("健康检查透传网关 traceId")
    void healthPropagatesTraceId() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "gw-health-001");

        Envelope<HealthView> envelope = controller.health(request);

        assertThat(envelope.traceId()).isEqualTo("gw-health-001");
    }
}