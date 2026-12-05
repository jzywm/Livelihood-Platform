package com.msz.delivery.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;

/**
 * 任务 2.2 验收：{@link GlobalExceptionHandler} 对 spec 承诺的 8 个错误码逐个钉死
 * 「HTTP 状态 + {@code Envelope.code}」，并验证 traceId 只读取/透传、不生成。
 *
 * <p>纯单元测试：不启动 Spring 容器、不触库、不触 Redis——handler 是纯映射，直接 new 即可
 * （与 TRADE 的 handler 单测口径一致）。</p>
 */
class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    @DisplayName("1001 缺参数（Idempotency-Key 缺失路径）→ 400 + code=1001")
    void mapsParamMissingTo400And1001() throws Exception {
        ResponseEntity<Envelope<Object>> response = handler.handleMissingParameter(
                new MissingServletRequestParameterException("Idempotency-Key", "String"),
                newRequest(null));

        assertFailure(response, HttpStatus.BAD_REQUEST, DeliveryErrorCode.PARAM_MISSING, null);
    }

    @Test
    @DisplayName("2001 未认证（内部 Token 缺失/不匹配、缺 X-User-Id）→ 401 + code=2001")
    void mapsUnauthorizedTo401And2001() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.UNAUTHORIZED), newRequest(null));

        assertFailure(response, HttpStatus.UNAUTHORIZED, DeliveryErrorCode.UNAUTHORIZED, null);
    }

    @Test
    @DisplayName("2002 越权（非本单骑手/买家路径）→ 403 + code=2002")
    void mapsForbiddenTo403And2002() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN), newRequest(null));

        assertFailure(response, HttpStatus.FORBIDDEN, DeliveryErrorCode.FORBIDDEN, null);
    }

    @Test
    @DisplayName("2004 心跳超频（限流路径）→ 429 + code=2004")
    void mapsRateLimitedTo429And2004() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.RATE_LIMITED), newRequest(null));

        assertFailure(response, HttpStatus.TOO_MANY_REQUESTS, DeliveryErrorCode.RATE_LIMITED, null);
    }

    @Test
    @DisplayName("3006 订单不存在 → 404 + code=3006")
    void mapsObjectNotFoundTo404And3006() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.OBJECT_NOT_FOUND), newRequest(null));

        assertFailure(response, HttpStatus.NOT_FOUND, DeliveryErrorCode.OBJECT_NOT_FOUND, null);
    }

    @Test
    @DisplayName("3007 围栏外 → 422 + code=3007 + data.reason=GEOFENCE_FAILED")
    void mapsStatusNotAllowedTo422And3007WithReason() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                        DeliveryErrorReason.GEOFENCE_FAILED),
                newRequest(null));

        assertFailure(response, HttpStatus.UNPROCESSABLE_ENTITY, DeliveryErrorCode.STATUS_NOT_ALLOWED,
                Map.of("reason", "GEOFENCE_FAILED"));
    }

    @Test
    @DisplayName("3007 送达后位置不可见 → 422 + data.reason=LOCATION_NOT_VISIBLE")
    void mapsLocationNotVisible() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                        DeliveryErrorReason.LOCATION_NOT_VISIBLE),
                newRequest(null));

        assertFailure(response, HttpStatus.UNPROCESSABLE_ENTITY, DeliveryErrorCode.STATUS_NOT_ALLOWED,
                Map.of("reason", "LOCATION_NOT_VISIBLE"));
    }

    @Test
    @DisplayName("3008 幂等键冲突 → 409 + code=3008")
    void mapsIdempotencyConflictTo409And3008() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.IDEMPOTENCY_CONFLICT), newRequest(null));

        assertFailure(response, HttpStatus.CONFLICT, DeliveryErrorCode.IDEMPOTENCY_CONFLICT, null);
    }

    @Test
    @DisplayName("5002 依赖超时/熔断 → 503 + code=5002（§1.5 的 503+5002 口径）")
    void mapsDependencyTimeoutTo503And5002() {
        ResponseEntity<Envelope<Object>> response = handler.handleDependencyTimeout(
                new TimeoutException("redis read timeout"), newRequest(null));

        assertFailure(response, HttpStatus.SERVICE_UNAVAILABLE, DeliveryErrorCode.DEPENDENCY_TIMEOUT, null);
    }

    @Test
    @DisplayName("方法不匹配 → 405 + code=3006（R24：按「此地址+此方法」不存在，不用 1002 冒充，也不落进 500+5000）")
    void mapsMethodNotSupportedTo405And3006() {
        ResponseEntity<Envelope<Object>> response = handler.handleMethodNotSupported(
                new HttpRequestMethodNotSupportedException("GET", List.of("POST")), newRequest(null));

        assertFailure(response, HttpStatus.METHOD_NOT_ALLOWED, DeliveryErrorCode.OBJECT_NOT_FOUND, null);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().message()).as("3006 的默认文案是「对象不存在」")
                .isEqualTo("对象不存在");
        assertThat(response.getBody().message()).as("响应体不回显允许的方法列表").doesNotContain("POST");
    }

    @Test
    @DisplayName("未分类异常兜底 → 500 + code=5000（细节不外泄）")
    void mapsUnexpectedTo500And5000() {
        ResponseEntity<Envelope<Object>> response = handler.handleUnexpected(
                new IllegalStateException("内部细节不得出现在响应体"), newRequest(null));

        assertFailure(response, HttpStatus.INTERNAL_SERVER_ERROR, ErrorCode.INTERNAL_ERROR, null);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().message()).doesNotContain("内部细节");
    }

    @Test
    @DisplayName("traceId 透传：合法 X-Request-Id 原样进入 Envelope，不生成新值")
    void propagatesIncomingTraceId() {
        ResponseEntity<Envelope<Object>> response = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN),
                newRequest("gateway-7f3a9c"));

        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().traceId()).isEqualTo("gateway-7f3a9c");
    }

    @Test
    @DisplayName("traceId 缺失/不合法：留空串，不伪造、不拒绝请求")
    void leavesTraceIdEmptyWhenAbsentOrIllegal() {
        ResponseEntity<Envelope<Object>> absent = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN), newRequest(null));
        ResponseEntity<Envelope<Object>> illegal = handler.handleBusiness(
                new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN), newRequest("bad trace/../id"));

        assertThat(absent.getBody()).isNotNull();
        assertThat(illegal.getBody()).isNotNull();
        assertThat(absent.getBody().traceId()).isEmpty();
        assertThat(absent.getBody().traceId()).isEqualTo(TraceId.ABSENT);
        assertThat(illegal.getBody().traceId()).isEmpty();
    }

    @Test
    @DisplayName("业务码集中定义：8 个码都属于本服务承诺集合，1002 不在其中")
    void deliveryErrorCodesAreTheOnlyEight() {
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.UNAUTHORIZED)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.PARAM_MISSING)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.FORBIDDEN)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.RATE_LIMITED)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.OBJECT_NOT_FOUND)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.STATUS_NOT_ALLOWED)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.IDEMPOTENCY_CONFLICT)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(DeliveryErrorCode.DEPENDENCY_TIMEOUT)).isTrue();
        assertThat(DeliveryErrorCode.isDeliveryCode(ErrorCode.PARAM_FORMAT)).isFalse();
    }

    private static MockHttpServletRequest newRequest(String traceId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (traceId != null) {
            request.addHeader(TraceId.HEADER_NAME, traceId);
        }
        return request;
    }

    private static void assertFailure(ResponseEntity<Envelope<Object>> response, HttpStatus expectedStatus,
                                      int expectedCode, Map<String, String> expectedDetails) {
        assertThat(response.getStatusCode()).as("HTTP 状态").isEqualTo(expectedStatus);
        Envelope<Object> body = response.getBody();
        assertThat(body).as("响应信封").isNotNull();
        assertThat(body.code()).as("Envelope.code").isEqualTo(expectedCode);
        assertThat(body.message()).as("message 取平台默认文案").isEqualTo(ErrorCode.message(expectedCode));
        assertThat(body.timestamp()).as("timestamp 必填").isNotBlank();
        if (expectedDetails == null) {
            assertThat(body.data()).as("非 3007 的 data 恒为 null").isNull();
        } else {
            assertThat(body.data()).as("3007 的 data.reason").isEqualTo(expectedDetails);
        }
    }
}