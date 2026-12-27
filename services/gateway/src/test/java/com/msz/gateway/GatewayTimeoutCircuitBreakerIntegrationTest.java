package com.msz.gateway;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.msz.gateway.auth.TestJwt;
import com.msz.gateway.ops.GatewayFallbackController;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

import java.time.Duration;
import java.util.Map;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * W120 独立回归:经 {@code TimeoutFilter} 产生的超时异常必须被 Resilience4j 熔断器计入失败率。
 *
 * <p>测试固定时序:把 ACC 路由的 {@code metadata.timeout} 临时覆盖为 200ms,WireMock 固定延迟
 * 1200ms,使每次请求稳定触发一次路由超时;不依赖生产 1s 墙钟,也不依赖偶发网络失败。连续 4 次
 * 超时达到 {@code minimumNumberOfCalls=4} 后熔断打开,下一次请求快速失败返回 503+5002+
 * {@code X-Gateway-Fallback: true};前 4 次超时本身返回 504+5002 且不带该标记头。</p>
 *
 * <p>本测试使用随机端口与独立 WireMock,不占用 8080/8081,不触碰运行中的网关实例。</p>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "gateway.store=memory",
                "gateway.auth.jwt-secret=" + TestSecrets.FIXTURE_SECRET,
                "gateway.rate-limit.ip.capacity=10000",
                "gateway.rate-limit.read.capacity=10000",
                // 测试属性源对 routes 列表整体覆盖(Spring Boot 列表不跨属性源合并),因此在同一属性源
                // 内重建 ACC 路由,只把 metadata.timeout 改为 200ms,避免依赖真实 1s 超时。
                "spring.cloud.gateway.server.webflux.routes[0].id=acc",
                "spring.cloud.gateway.server.webflux.routes[0].uri=${GATEWAY_ACC_URI:http://localhost:8080}",
                "spring.cloud.gateway.server.webflux.routes[0].predicates[0]=Path=/api/v1/acc/**",
                "spring.cloud.gateway.server.webflux.routes[0].filters[0]=PreserveHostHeader",
                "spring.cloud.gateway.server.webflux.routes[0].filters[1]=RewritePath=/api/v1/(?<segment>.*), /$\\{segment}",
                "spring.cloud.gateway.server.webflux.routes[0].filters[2].name=CircuitBreaker",
                "spring.cloud.gateway.server.webflux.routes[0].filters[2].args.name=accCircuitBreaker",
                "spring.cloud.gateway.server.webflux.routes[0].filters[2].args.fallbackUri=forward:/gateway-fallback",
                "spring.cloud.gateway.server.webflux.routes[0].metadata.timeout=200",
                // 熔断打开后保持足够久,避免第 5 次请求时恰好进入半开而偶发打到下游。
                "resilience4j.circuitbreaker.configs.default.waitDurationInOpenState=30s"
        })
class GatewayTimeoutCircuitBreakerIntegrationTest {

    /** 与测试属性一致:4 次超时达到 minimumNumberOfCalls,下一次进入熔断快速失败。 */
    private static final int TIMEOUTS_TO_OPEN = 4;

    private static final WireMockServer downstream = new WireMockServer(options().dynamicPort());

    static {
        downstream.start();
    }

    @DynamicPropertySource
    static void routeProperties(DynamicPropertyRegistry registry) {
        registry.add("GATEWAY_ACC_URI", () -> "http://localhost:" + downstream.port());
    }

    @LocalServerPort
    private int port;

    @Autowired
    private RouteDefinitionLocator routeDefinitionLocator;

    private WebTestClient client;

    @BeforeEach
    void setUp() {
        client = WebTestClient.bindToServer().baseUrl("http://localhost:" + port)
                .responseTimeout(Duration.ofSeconds(10)).build();
        downstream.resetAll();
        // 固定延迟 1200ms,远大于本测试的 200ms 路由超时:必然走 TimeoutFilter,而非连接错误。
        downstream.stubFor(get("/acc/slow")
                .willReturn(aResponse().withFixedDelay(1200).withStatus(200).withBody("late")));
    }

    @AfterAll
    static void stopDownstream() {
        downstream.stop();
    }

    private String jwt() {
        return TestJwt.sign(Map.of("sub", "u1", "role", "CONSUMER", "jti", "j-1", "mfa", false),
                TestSecrets.FIXTURE_SECRET, 300);
    }

    @Test
    void timeoutsProducedByTimeoutFilterOpenCircuitBreakerAndReturn503WithFallbackMarker() {
        // 先确认本测试上下文确实使用 200ms 超时(而非生产 1s),保证时序由测试固定。
        Object timeout = routeDefinitionLocator.getRouteDefinitions()
                .filter(definition -> "acc".equals(definition.getId()))
                .next()
                .block(Duration.ofSeconds(5))
                .getMetadata().get("timeout");
        assertThat(String.valueOf(timeout)).isEqualTo("200");

        // 1) 连续 4 次路由超时:每次都是超时本身的 504+5002,不带熔断降级标记头。
        for (int i = 0; i < TIMEOUTS_TO_OPEN; i++) {
            client.get().uri("/api/v1/acc/slow")
                    .header("Authorization", "Bearer " + jwt())
                    .exchange()
                    .expectStatus().isEqualTo(504)
                    .expectHeader().doesNotExist(GatewayFallbackController.FALLBACK_HEADER)
                    .expectBody()
                    .jsonPath("$.code").isEqualTo(5002);
        }

        // 2) 超时异常已被熔断器记录并达到阈值:第 5 次直接快速失败到 fallback。
        client.get().uri("/api/v1/acc/slow")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectHeader().valueEquals(GatewayFallbackController.FALLBACK_HEADER, "true")
                .expectBody()
                .jsonPath("$.code").isEqualTo(5002);
    }
}
