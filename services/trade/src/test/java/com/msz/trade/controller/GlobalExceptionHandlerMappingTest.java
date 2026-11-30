package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * design D14 映射表逐条钉死（本组一次性落全，后续组按码抛出、不再改本类）。
 *
 * <p>不启动 Spring：直接 new {@code GlobalExceptionHandler} 调 handler 方法，断言
 * 「HTTP 状态 + 业务码」双轨与响应体形状（{@code data=null}、{@code message} 取
 * {@link ErrorCode#message(int)}）。</p>
 */
class GlobalExceptionHandlerMappingTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    private final HttpServletRequest request = mock(HttpServletRequest.class);

    @Test
    @DisplayName("D14 映射表：1003→400、2002/2003→403、3006→404、3007→422、3008→409、5002→504、5003→503")
    void d14MappingTableIsComplete() {
        when(request.getHeader("X-Request-Id")).thenReturn("trace-g4");

        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.PARAM_RANGE)).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.FORBIDDEN)).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.MFA_REQUIRED)).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.OBJECT_NOT_FOUND)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.STATUS_NOT_ALLOWED))
                .isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.IDEMPOTENCY_CONFLICT)).isEqualTo(HttpStatus.CONFLICT);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.DEPENDENCY_TIMEOUT)).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.GATEWAY_UNAVAILABLE))
                .isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
    }

    @Test
    @DisplayName("缺 created_at 的 1003 → 400，响应体 data=null、message 取 ErrorCode 文案、traceId 透传")
    void missingCreatedAtRenders400With1003() {
        when(request.getHeader("X-Request-Id")).thenReturn("trace-g4");

        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new TradeBusinessException(ErrorCode.PARAM_RANGE, "按月分表缺少 created_at 参数"), request);

        assertThat(response.getStatusCode().value()).isEqualTo(400);
        Envelope<Object> body = response.getBody();
        assertThat(body).isNotNull();
        assertThat(body.code()).isEqualTo(1003);
        assertThat(body.message()).isEqualTo(ErrorCode.message(ErrorCode.PARAM_RANGE));
        assertThat(body.data()).as("错误响应 data 恒 null").isNull();
        assertThat(body.traceId()).isEqualTo("trace-g4");
    }

    @Test
    @DisplayName("IllegalStateException 不全局映射成 1003：兜底 500 + 5000（Ruling 3 禁止无差别映射）")
    void illegalStateIsNotTranslatedTo1003() {
        when(request.getHeader("X-Request-Id")).thenReturn("trace-g4");

        ResponseEntity<Envelope<Object>> response =
                handler.handleUnexpected(new IllegalStateException("程序缺陷不应该报 400"), request);

        assertThat(response.getStatusCode().value()).isEqualTo(500);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(response.getBody().code()).isNotEqualTo(ErrorCode.PARAM_RANGE);
    }
}