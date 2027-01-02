package com.msz.gateway.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.gateway.config.GatewayProperties;
import com.msz.gateway.error.GatewayErrorWebExceptionHandler;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 任务 6.3 验证:TimeoutFilter——路由级超时分级(metadata.timeout),
 * 超时 → 504+5002;未配置超时用默认 1s;快速响应正常放行。
 */
class TimeoutFilterTest {

    private final GatewayErrorWebExceptionHandler errors =
            new GatewayErrorWebExceptionHandler(new ObjectMapper());

    private MockServerWebExchange exchangeWithRouteTimeout(Object timeout) {
        return exchangeWithRouteTimeout("/api/v1/acc/slow", timeout);
    }

    private MockServerWebExchange exchangeWithRouteTimeout(String path, Object timeout) {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get(path).build());
        Route route = Route.async()
                .id("acc")
                .uri("http://localhost:8080")
                .asyncPredicate(ex -> Mono.just(true))
                .metadata(Map.of("timeout", timeout))
                .build();
        exchange.getAttributes().put(ServerWebExchangeUtils.GATEWAY_ROUTE_ATTR, route);
        return exchange;
    }

    private TimeoutFilter recommendedOverrideFilter() {
        GatewayProperties properties = new GatewayProperties(
                GatewayProperties.Auth.of(List.of(), ""),
                GatewayProperties.RateLimit.defaults(),
                GatewayProperties.Store.MEMORY,
                List.of(),
                List.of(new GatewayProperties.PathTimeout(
                        "/api/v1/prod/items/recommended", 5000L)));
        return new TimeoutFilter(properties);
    }

    private Mono<Void> slowChain(MockServerWebExchange exchange, long delayMillis) {
        return Mono.delay(Duration.ofMillis(delayMillis)).then(writeOk(exchange));
    }

    private Mono<Void> writeOk(MockServerWebExchange exchange) {
        byte[] bytes = "ok".getBytes(StandardCharsets.UTF_8);
        exchange.getResponse().setStatusCode(HttpStatus.OK);
        exchange.getResponse().getHeaders().setContentType(MediaType.TEXT_PLAIN);
        DataBuffer buffer = exchange.getResponse().bufferFactory().wrap(bytes);
        return exchange.getResponse().writeWith(Mono.just(buffer));
    }

    @Test
    void timesOutWhenDownstreamExceedsRouteTimeout() {
        MockServerWebExchange exchange = exchangeWithRouteTimeout(50);
        TimeoutFilter filter = new TimeoutFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 200))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(504);
        assertThat(exchange.getResponse().getBodyAsString().block()).contains("\"code\":5002");
    }

    @Test
    void passesWhenDownstreamIsFast() {
        MockServerWebExchange exchange = exchangeWithRouteTimeout(1000);
        TimeoutFilter filter = new TimeoutFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 20))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(200);
    }

    @Test
    void usesDefaultTimeoutWhenRouteHasNoMetadata() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/acc/me").build());
        Route route = Route.async()
                .id("acc")
                .uri("http://localhost:8080")
                .asyncPredicate(ex -> Mono.just(true))
                .build();
        exchange.getAttributes().put(ServerWebExchangeUtils.GATEWAY_ROUTE_ATTR, route);
        TimeoutFilter filter = new TimeoutFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 20))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(200);
    }

    @Test
    void recommendedSlowColdStartPassesWithinPathOverride() {
        // 推荐路径：路由 metadata 为 prod 档 1000ms，路径覆盖放宽到 5000ms；下游 1.2s 仍应 200
        MockServerWebExchange exchange = exchangeWithRouteTimeout(
                "/api/v1/prod/items/recommended?page=1&pageSize=10", 1000);
        TimeoutFilter filter = recommendedOverrideFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 1200))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(200);
    }

    @Test
    void otherProdPathStillUsesOneSecondRouteTimeout() {
        // 同一过滤器、同一 prod 路由：未列入 gateway.path-timeouts 的路径仍按 metadata.timeout 1000ms
        MockServerWebExchange exchange = exchangeWithRouteTimeout(
                "/api/v1/prod/items/other", 1000);
        TimeoutFilter filter = recommendedOverrideFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 1200))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(504);
        assertThat(exchange.getResponse().getBodyAsString().block()).contains("\"code\":5002");
    }

    @Test
    void pathOverrideReadsOriginalPathBeforeRewrite() {
        // 真实链路上 TimeoutFilter(order 100) 在 RewritePath(2) 之后执行：必须按改写前原始路径命中覆盖
        MockServerWebExchange exchange = exchangeWithRouteTimeout("/prod/items/recommended", 10);
        exchange.getAttributes().put(
                "gateway.originalPath", "/api/v1/prod/items/recommended");
        TimeoutFilter filter = recommendedOverrideFilter();

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 50))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(200);
    }

    @Test
    void invalidPathTimeoutEntriesAreIgnoredAndRouteTimeoutStillApplies() {
        GatewayProperties properties = new GatewayProperties(
                GatewayProperties.Auth.of(List.of(), ""),
                GatewayProperties.RateLimit.defaults(),
                GatewayProperties.Store.MEMORY,
                List.of(),
                List.of(
                        new GatewayProperties.PathTimeout("/api/v1/prod/../items/recommended", 5000L),
                        new GatewayProperties.PathTimeout("/api/v1/prod/items/recommended", 0L),
                        new GatewayProperties.PathTimeout(null, 5000L)));
        TimeoutFilter filter = new TimeoutFilter(properties);
        MockServerWebExchange exchange = exchangeWithRouteTimeout(
                "/api/v1/prod/items/recommended", 50);

        StepVerifier.create(filter.filter(exchange, ex -> slowChain(exchange, 200))
                        .onErrorResume(e -> errors.handle(exchange, e)))
                .verifyComplete();

        assertThat(exchange.getResponse().getStatusCode().value()).isEqualTo(504);
    }
}
