package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.web.TraceId;
import com.msz.prod.infrastructure.web.TraceIdSupport;
import com.msz.prod.support.FakeIdempotencyStore;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

/**
 * 读取层横切口径单测（test-plan {@code UT-E01} / {@code UT-E02} / {@code UT-E03}）：
 * traceId 只读不生成、错误信封键序固定、业务码不自造且映射到固定 HTTP 状态。
 *
 * <p>不依赖真实 Redis / MySQL：缺键用例用 {@link FakeIdempotencyStore} 驱动真实的
 * {@link IdempotencyExecutor}，其余用例直接调用 handler 方法（容器无关）。</p>
 */
class GlobalExceptionHandlerTest {

    private static final String LEGAL_TRACE_ID = "trace-prod-7f3a";

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();
    private final ObjectMapper objectMapper = new ObjectMapper();

    // ── UT-E01：traceId 只读取 ────────────────────────────────────────────────

    @Test
    void legalTraceIdIsCarriedVerbatimIntoTheEnvelope() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader(TraceId.HEADER_NAME, LEGAL_TRACE_ID);

        ResponseEntity<Envelope<Object>> response =
                handler.handleIllegalArgument(new IllegalStateException("月表路由缺 createdAt"), request);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(response.getBody().traceId()).isEqualTo(LEGAL_TRACE_ID);
    }

    @Test
    void missingBlankOrIllegalTraceIdStaysEmptyAndRequestIsNotRejected() {
        List<String> headerValues = new ArrayList<>();
        headerValues.add(null);
        headerValues.add("");
        headerValues.add("   ");
        headerValues.add("bad trace id");
        headerValues.add("a".repeat(65));
        headerValues.add("trace/with/slash");

        for (String headerValue : headerValues) {
            MockHttpServletRequest request = new MockHttpServletRequest();
            if (headerValue != null) {
                request.addHeader(TraceId.HEADER_NAME, headerValue);
            }

            ResponseEntity<Envelope<Object>> response =
                    handler.handleIllegalArgument(new IllegalArgumentException("参数非法"), request);

            assertThat(response.getBody()).isNotNull();
            assertThat(response.getBody().traceId())
                    .as("traceId 头为 %s 时信封留空串（不生成、不拒绝）", headerValue)
                    .isEmpty();
            assertThat(response.getBody().code()).isEqualTo(ErrorCode.PARAM_RANGE);
            assertThat(TraceIdSupport.of(request)).isEmpty();
        }
    }

    @Test
    void infrastructureWebAdapterDelegatesToCommonTraceId() {
        MockHttpServletRequest legal = new MockHttpServletRequest();
        legal.addHeader("X-Request-Id", LEGAL_TRACE_ID);

        assertThat(TraceIdSupport.REQUEST_ID_HEADER).isEqualTo(TraceId.HEADER_NAME).isEqualTo("X-Request-Id");
        assertThat(TraceIdSupport.of(legal)).isEqualTo(LEGAL_TRACE_ID);
        assertThat(TraceIdSupport.of(new MockHttpServletRequest())).isEmpty();
        assertThat(TraceIdSupport.propagate(TraceIdSupport.of(new MockHttpServletRequest()))).isEmpty();
    }

    // ── UT-E02：错误信封结构 ────────────────────────────────────────────────

    @Test
    void errorEnvelopeKeepsCommonKeyOrderAndFields() throws IOException {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader(TraceId.HEADER_NAME, LEGAL_TRACE_ID);

        ResponseEntity<Envelope<Object>> response =
                handler.handleIdempotency(new IdempotencyException(ErrorCode.IDEMPOTENCY_CONFLICT), request);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        JsonNode envelope = objectMapper.readTree(objectMapper.writeValueAsString(response.getBody()));

        List<String> keys = new ArrayList<>();
        envelope.fieldNames().forEachRemaining(keys::add);
        assertThat(keys).containsExactly("code", "message", "data", "traceId", "timestamp");
        assertThat(envelope.get("code").asInt()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(envelope.get("message").asText())
                .isEqualTo(ErrorCode.message(ErrorCode.IDEMPOTENCY_CONFLICT));
        assertThat(envelope.get("data").isNull()).isTrue();
        assertThat(envelope.get("traceId").asText()).isEqualTo(LEGAL_TRACE_ID);
        assertThat(Instant.parse(envelope.get("timestamp").asText())).isNotNull();
    }

    // ── 错误码 × HTTP 状态映射 ─────────────────────────────────────────────

    @Test
    void codeToStatusMappingMatchesTheContract() {
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.PARAM_MISSING)).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.PARAM_FORMAT)).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.PARAM_RANGE)).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.FORBIDDEN)).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.OBJECT_NOT_FOUND)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.LICENSE_FAILED))
                .isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.MERCHANT_NOT_ONBOARDED))
                .isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.STATUS_NOT_ALLOWED))
                .isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.IDEMPOTENCY_CONFLICT)).isEqualTo(HttpStatus.CONFLICT);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.DEPENDENCY_TIMEOUT))
                .isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(GlobalExceptionHandler.statusOf(ErrorCode.INTERNAL_ERROR))
                .isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    }

    @Test
    void missingIdempotencyKeyBecomes400With1001() {
        IdempotencyExecutor executor = new IdempotencyExecutor(new FakeIdempotencyStore(), 86_400L);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader(TraceId.HEADER_NAME, LEGAL_TRACE_ID);

        IdempotencyException missingKey = org.assertj.core.api.Assertions.catchThrowableOfType(
                () -> executor.execute("prod:item:create:sup_1", null, () -> "item_9001"),
                IdempotencyException.class);

        assertThat(missingKey).isNotNull();
        assertThat(missingKey.getCode()).isEqualTo(ErrorCode.PARAM_MISSING);
        ResponseEntity<Envelope<Object>> response = handler.handleIdempotency(missingKey, request);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.PARAM_MISSING);
    }

    @Test
    void dependencyReadTimeoutBecomes504With5002() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader(TraceId.HEADER_NAME, LEGAL_TRACE_ID);

        ResponseEntity<Envelope<Object>> response =
                handler.handleDependencyTimeout(new TimeoutException("CRED read timed out"), request);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT);
        assertThat(response.getBody().traceId()).isEqualTo(LEGAL_TRACE_ID);
    }

    @Test
    void unclassifiedFailureFallsBackTo500WithInternalError() {
        ResponseEntity<Envelope<Object>> response =
                handler.handleUnexpected(new RuntimeException("boom"), new MockHttpServletRequest());

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(response.getBody().data()).isNull();
    }

    // ── UT-E03：错误码不自造 ────────────────────────────────────────────────

    @Test
    void handlerOnlyUsesPlatformErrorCodeConstants() throws IOException {
        String source = Files.readString(sourceFile(), StandardCharsets.UTF_8);
        String codeOnly = source
                .replaceAll("(?s)/\\*.*?\\*/", "")
                .replaceAll("(?m)//.*$", "");

        assertThat(Pattern.compile("(?<![\\w.])[1-5]\\d{3}(?![\\w])").matcher(codeOnly).find())
                .as("handler 不得出现字面量业务码，码值一律取 ErrorCode 常量（UT-E03）")
                .isFalse();
        assertThat(codeOnly)
                .contains("ErrorCode.PARAM_MISSING")
                .contains("ErrorCode.PARAM_FORMAT")
                .contains("ErrorCode.PARAM_RANGE")
                .contains("ErrorCode.OBJECT_NOT_FOUND")
                .contains("ErrorCode.IDEMPOTENCY_CONFLICT")
                .contains("ErrorCode.DEPENDENCY_TIMEOUT")
                .contains("ErrorCode.INTERNAL_ERROR")
                .contains("ErrorResponse.of(");
    }

    private static Path sourceFile() {
        Path moduleRelative = Path.of("src/main/java/com/msz/prod/controller/GlobalExceptionHandler.java");
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/prod/src/main/java/com/msz/prod/controller/GlobalExceptionHandler.java");
    }
}