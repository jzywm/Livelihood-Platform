package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.application.score.ScoreEventService;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.ScoreEventResult;
import com.msz.cred.pojo.dto.ScoreEventRequest;
import com.msz.cred.pojo.vo.ScoreEventView;
import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

/**
 * {@link ScoreEventController} 单测（任务 6.2）：信封结构、traceId 透传、{@code *Result → *View} 映射，
 * 以及「方法签名 = {@code @PostMapping("/cred/score/events")} + {@code @RequestBody ScoreEventRequest}
 * + 返回 {@code Envelope<ScoreEventView>}」的契约级断言。
 *
 * <p>不启 Spring 上下文、不连库；应用用例用 Mockito 替身，控制器只验证薄映射（G-04 / G-09 / G-14）。
 * 控制器<b>不</b>包含任何 Token 校验——401 由 {@code InternalTokenFilter} 在 Filter 层产生（design D6）。</p>
 */
class ScoreEventControllerTest {

    private ScoreEventService scoreEventService;
    private ScoreEventController controller;

    @BeforeEach
    void setUp() {
        scoreEventService = mock(ScoreEventService.class);
        controller = new ScoreEventController(scoreEventService);
    }

    @Test
    @DisplayName("POST /cred/score/events：统一信封 + View 字段映射 + traceId 只透传")
    void reportReturnsEnvelopeWithView() {
        ScoreEventRequest request = new ScoreEventRequest("m_5001", "MERCHANT", "TRADE_REVIEW",
                new BigDecimal("10"), "TRADE", "BIZ-1");
        when(scoreEventService.report(any(ScoreEventRequest.class), any(LocalDateTime.class)))
                .thenReturn(new ScoreEventResult("m_5001", "MERCHANT", new BigDecimal("80"), 4,
                        "2026-11-21T04:00:00Z"));

        MockHttpServletRequest http = new MockHttpServletRequest();
        http.addHeader(TraceId.HEADER_NAME, "trace-6-2");
        Envelope<ScoreEventView> envelope = controller.report(request, http);

        assertThat(envelope.code()).isZero();
        assertThat(envelope.traceId()).isEqualTo("trace-6-2");
        assertThat(envelope.data()).isNotNull();
        assertThat(envelope.data().subjectId()).isEqualTo("m_5001");
        assertThat(envelope.data().subjectType()).isEqualTo("MERCHANT");
        assertThat(envelope.data().score()).isEqualByComparingTo("80");
        assertThat(envelope.data().version()).isEqualTo(4);
        assertThat(envelope.data().updatedAt()).isEqualTo("2026-11-21T04:00:00Z");
        verify(scoreEventService).report(any(ScoreEventRequest.class), any(LocalDateTime.class));
    }

    @Test
    @DisplayName("缺 X-Request-Id：traceId 透传空串，不生成新值")
    void reportDoesNotGenerateTraceId() {
        when(scoreEventService.report(any(ScoreEventRequest.class), any(LocalDateTime.class)))
                .thenReturn(new ScoreEventResult("p_9001", "PERSON", new BigDecimal("10"), 1,
                        "2026-11-21T04:00:00Z"));

        Envelope<ScoreEventView> envelope = controller.report(
                new ScoreEventRequest("p_9001", "PERSON", "LABOR_REVIEW", BigDecimal.ONE, "EMP", "B-2"),
                new MockHttpServletRequest());

        assertThat(envelope.traceId()).isEmpty();
    }

    @Test
    @DisplayName("应用层抛业务异常：控制器不吞异常（交给 GlobalExceptionHandler 映射）")
    void reportPropagatesBusinessException() {
        when(scoreEventService.report(any(ScoreEventRequest.class), any(LocalDateTime.class)))
                .thenThrow(new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：source"));

        assertThatThrownBy(() -> controller.report(
                new ScoreEventRequest("m_1", "MERCHANT", "TRADE_REVIEW", BigDecimal.ONE, null, "B-3"),
                new MockHttpServletRequest()))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
    }

    @Test
    @DisplayName("签名级断言：POST /cred/score/events + @RequestBody ScoreEventRequest + Envelope<ScoreEventView>")
    void reportSignatureMatchesContract() throws NoSuchMethodException {
        Method report = ScoreEventController.class.getMethod(
                "report", ScoreEventRequest.class, HttpServletRequest.class);

        assertThat(report.getAnnotation(PostMapping.class).value())
                .containsExactly("/cred/score/events");
        assertThat(report.getParameters()[0].isAnnotationPresent(RequestBody.class)).isTrue();

        ParameterizedType returnType = (ParameterizedType) report.getGenericReturnType();
        assertThat(returnType.getRawType()).isEqualTo(Envelope.class);
        assertThat(returnType.getActualTypeArguments()[0]).isEqualTo(ScoreEventView.class);
    }
}