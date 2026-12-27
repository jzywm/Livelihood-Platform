package com.msz.gateway.ops;

import com.msz.gateway.filter.TraceIdFilter;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.test.StepVerifier;

import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 任务 7.1 验证(降级侧):熔断 fallback 端点——仅接受网关内部 forward,且必须按失败形态分流
 * (design D1:超时 504+5002 / 熔断打开·无实例 503+5002,业务码同为 5002):
 * <ul>
 *   <li>熔断打开/下游连续失败 → 503+5002,带 {@code X-Gateway-Fallback} 标记头;</li>
 *   <li>下游等待超时 → 504+5002,<b>不带</b>降级标记头(超时不是降级);</li>
 *   <li>外部直接访问 → 404,不能伪造"降级/超时"响应。</li>
 * </ul>
 */
class GatewayFallbackControllerTest {

    private static final String CAUSE_ATTR = ServerWebExchangeUtils.CIRCUITBREAKER_EXECUTION_EXCEPTION_ATTR;

    private final GatewayFallbackController controller = new GatewayFallbackController();

    private MockServerWebExchange exchangeWithCause(String traceId, Throwable cause) {
        MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest
                .get("/gateway-fallback")
                .header(TraceIdFilter.TRACE_ID_HEADER, traceId));
        exchange.getAttributes().put(CAUSE_ATTR, cause);
        return exchange;
    }

    /** 按 HTTP 方法构造 fallback 端点请求；方法不影响降级语义，只用于验证映射不丢方法。 */
    private MockServerWebExchange exchange(String method, String traceId, Throwable cause) {
        MockServerHttpRequest.BaseBuilder<?> builder = switch (method) {
            case "GET" -> MockServerHttpRequest.get("/gateway-fallback");
            case "POST" -> MockServerHttpRequest.post("/gateway-fallback");
            case "PUT" -> MockServerHttpRequest.put("/gateway-fallback");
            case "DELETE" -> MockServerHttpRequest.delete("/gateway-fallback");
            case "PATCH" -> MockServerHttpRequest.patch("/gateway-fallback");
            default -> throw new IllegalArgumentException("unsupported method " + method);
        };
        if (traceId != null) {
            builder.header(TraceIdFilter.TRACE_ID_HEADER, traceId);
        }
        MockServerWebExchange exchange = MockServerWebExchange.from(builder);
        if (cause != null) {
            exchange.getAttributes().put(CAUSE_ATTR, cause);
        }
        return exchange;
    }

    @Test
    void returns503WithEnvelopeAndFallbackMarkerForInternalForward() {
        MockServerWebExchange exchange = exchangeWithCause("t-fb", new RuntimeException("downstream reset"));

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(503);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isEqualTo("true");
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getBody().message()).isEqualTo("依赖超时 / 熔断");
                    assertThat(response.getBody().traceId()).isEqualTo("t-fb");
                })
                .verifyComplete();
    }

    @Test
    void keeps503With5002WhenCircuitIsOpen() {
        // 熔断打开时 R4J 抛 CallNotPermittedException:这是「快速失败」,不是「等待超时」
        Throwable circuitOpen = CallNotPermittedException
                .createCallNotPermittedException(CircuitBreaker.ofDefaults("accCircuitBreaker"));
        MockServerWebExchange exchange = exchangeWithCause("t-open", circuitOpen);

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(503);
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isEqualTo("true");
                })
                .verifyComplete();
    }

    @Test
    void returns504With5002WhenFallbackWasCausedByRouteTimeout() {
        // TimeoutFilter 在熔断器作用域内抛出的超时被 fallback 捕获 → 必须还原成 504,不能降级成 503
        MockServerWebExchange exchange = exchangeWithCause("t-to", new TimeoutException("路由超时 1000ms"));

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(504);
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getBody().message()).isEqualTo("依赖超时 / 熔断");
                    assertThat(response.getBody().traceId()).isEqualTo("t-to");
                    // 超时不打降级标记头:运维据此区分「通道慢」与「熔断降级」
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isNull();
                })
                .verifyComplete();
    }

    @Test
    void generatesTraceIdWhenHeaderMissingViaTheSingleGatewayReadPath() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/gateway-fallback"));
        exchange.getAttributes().put(CAUSE_ATTR, new RuntimeException("downstream reset"));

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(503);
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getBody().traceId())
                            .matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
                })
                .verifyComplete();
    }

    @Test
    void rejectsExternalDirectAccessSoClientsCannotFakeDegradation() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/gateway-fallback"));

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(404);
                    assertThat(response.getBody().code()).isEqualTo(3006);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isNull();
                })
                .verifyComplete();
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "POST", "PUT", "DELETE"})
    void timeoutFallbackReturns504WithoutMarkerForEveryBusinessMethod(String method) {
        MockServerWebExchange exchange = exchange(method, "t-" + method,
                new TimeoutException("路由超时 1000ms"));

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(504);
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isNull();
                })
                .verifyComplete();
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "POST", "PUT", "DELETE"})
    void circuitOpenFallbackReturns503WithMarkerForEveryBusinessMethod(String method) {
        Throwable circuitOpen = CallNotPermittedException
                .createCallNotPermittedException(CircuitBreaker.ofDefaults("fallback-" + method));
        MockServerWebExchange exchange = exchange(method, "t-open-" + method, circuitOpen);

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(503);
                    assertThat(response.getBody().code()).isEqualTo(5002);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isEqualTo("true");
                })
                .verifyComplete();
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "POST", "PUT", "DELETE"})
    void directAccessWithoutCauseReturns404ForEveryBusinessMethod(String method) {
        MockServerWebExchange exchange = exchange(method, "t-direct-" + method, null);

        StepVerifier.create(controller.fallback(exchange))
                .assertNext(response -> {
                    assertThat(response.getStatusCode().value()).isEqualTo(404);
                    assertThat(response.getBody().code()).isEqualTo(3006);
                    assertThat(response.getHeaders().getFirst(GatewayFallbackController.FALLBACK_HEADER))
                            .isNull();
                })
                .verifyComplete();
    }
}
