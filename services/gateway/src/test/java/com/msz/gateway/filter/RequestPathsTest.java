package com.msz.gateway.filter;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * RequestPaths:统一入口原始路径保留——路由级 RewritePath 会剥离 /api/v1 前缀,
 * 白名单/限流分级/内部路径守卫必须读「改写前」的原始路径。
 */
class RequestPathsTest {

    @Test
    void returnsRequestPathWhenNothingPreserved() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/acc/me").build());

        assertThat(RequestPaths.of(exchange)).isEqualTo("/api/v1/acc/me");
    }

    @Test
    void returnsPreservedPathAfterRewrite() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/assist/chat").build());
        RequestPaths.preserve(exchange);

        // 模拟路由 RewritePath 后的请求路径
        ServerWebExchange rewritten = exchange.mutate()
                .request(exchange.getRequest().mutate().path("/assist/chat").build())
                .build();

        assertThat(rewritten.getRequest().getPath().value()).isEqualTo("/assist/chat");
        assertThat(RequestPaths.of(rewritten)).isEqualTo("/api/v1/assist/chat");
    }

    @Test
    void preserveIsIdempotent() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/acc/me").build());

        RequestPaths.preserve(exchange);
        RequestPaths.preserve(exchange);

        assertThat(RequestPaths.of(exchange)).isEqualTo("/api/v1/acc/me");
    }

    /**
     * 内部路径守卫的前缀匹配按「路径段边界」:前缀本身与其子路径命中,
     * 形似路径(internal-x)与同服务其他路径(items)不得蹭内部前缀而被误拦。
     * G5 覆盖本变更新增的两条守卫前缀(trade 既有、prod 由 C-18 追加)。
     */
    @ParameterizedTest(name = "{0} vs {1} → {2}")
    @CsvSource({
            "/api/v1/prod/internal,            /api/v1/prod/internal/, true",
            "/api/v1/prod/internal/,           /api/v1/prod/internal/, true",
            "/api/v1/prod/internal/seckill,    /api/v1/prod/internal/, true",
            "/api/v1/prod/internal-x,          /api/v1/prod/internal/, false",
            "/api/v1/prod/items,               /api/v1/prod/internal/, false",
            "/api/v1/prod/internal,            /api/v1/trade/internal/, false",
            "/api/v1/trade/internal,           /api/v1/trade/internal/, true",
            "/api/v1/trade/internal/,          /api/v1/trade/internal/, true",
            "/api/v1/trade/internal/items/i-1, /api/v1/trade/internal/, true",
            "/api/v1/trade/internal-x,         /api/v1/trade/internal/, false",
            "/api/v1/trade/orders,             /api/v1/trade/internal/, false",
            "/api/v1/trade/internal,           /api/v1/prod/internal/, false"
    })
    void matchesPrefixHonorsSegmentBoundary(String path, String prefix, boolean expected) {
        assertThat(RequestPaths.matchesPrefix(path, prefix)).isEqualTo(expected);
    }
}
