package com.msz.gateway;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.msz.gateway.auth.TestJwt;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cloud.gateway.filter.FilterDefinition;
import org.springframework.cloud.gateway.route.RouteDefinition;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

import java.util.List;
import java.util.Map;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.anyRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.ok;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * 2026-11-21 接入验证(ACC/CRED/ASSIST/AICORE 已实现服务;2026-11-23 追加 PROFILE,路由表 8 条):
 * 路径重写、四头身份透传、内部接口守卫(404+3006 且下游零请求)、
 * 按路由超时(504+5002)、路由表八条与按路由命名的熔断实例。
 * CIVIC 已随裁剪移除:原 civic 的三条断言结构改写为 cred(覆盖不减少),
 * 另保留一条「civic 前缀带 JWT 也 404+3006」的裁剪生效用例。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "gateway.store=memory",
                "gateway.auth.jwt-secret=" + TestSecrets.FIXTURE_SECRET,
                "gateway.rate-limit.ip.capacity=10000",
                "gateway.rate-limit.read.capacity=10000",
                "gateway.rate-limit.write.capacity=10000",
                "gateway.rate-limit.ai.capacity=10000",
                "gateway.rate-limit.funds.capacity=10000"
        })
class GatewayImplementedServiceRoutesIntegrationTest {

    private static final WireMockServer downstream = new WireMockServer(options().dynamicPort());

    static {
        downstream.start();
    }

    @DynamicPropertySource
    static void routeProperties(DynamicPropertyRegistry registry) {
        String base = "http://localhost:" + downstream.port();
        registry.add("GATEWAY_CRED_URI", () -> base);
        registry.add("GATEWAY_ASSIST_URI", () -> base);
        registry.add("GATEWAY_AICORE_URI", () -> base);
        registry.add("GATEWAY_PROFILE_URI", () -> base);
        registry.add("GATEWAY_PROD_URI", () -> base);
        registry.add("GATEWAY_TRADE_URI", () -> base);
    }

    @LocalServerPort
    private int port;

    @Autowired
    private RouteDefinitionLocator routeDefinitionLocator;

    private WebTestClient client;

    @BeforeEach
    void setUp() {
        client = WebTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
        downstream.resetRequests();
    }

    @BeforeAll
    static void stubDownstream() {
        downstream.stubFor(get(urlEqualTo("/cred/merchants")).willReturn(ok("cred-ok")));
        downstream.stubFor(get(urlEqualTo("/cred/slow"))
                .willReturn(aResponse().withFixedDelay(3500).withBody("slow")));
        // W119：cred 路由超时 3s 下，1.5s 的慢请求必须成功，证明 Resilience4j 默认 1s 的
        // TimeLimiter 已关闭、实际超时只由路由 metadata.timeout 决定（否则 1.5s 会被截断成 504）。
        // 2026-12-20:cred 回 1000ms 后该用例改为证明 1.5s 慢请求被 1s 路由超时截断;
        // 「>1s 路由不被默认 TimeLimiter 提前截断」由 trade(3s) 的 1.5s 慢请求继续覆盖。
        downstream.stubFor(get(urlEqualTo("/cred/slow-1500"))
                .willReturn(aResponse().withFixedDelay(1500).withBody("slow-within-timeout")));
        downstream.stubFor(get(urlEqualTo("/trade/slow-1500"))
                .willReturn(aResponse().withFixedDelay(1500).withBody("slow-within-timeout")));
        downstream.stubFor(post(urlEqualTo("/assist/chat")).willReturn(ok("assist-ok")));
        downstream.stubFor(get(urlEqualTo("/aicore/tasks/t-1")).willReturn(ok("aicore-ok")));
        downstream.stubFor(get(urlEqualTo("/profile/me")).willReturn(ok("profile-ok")));
        downstream.stubFor(get(urlEqualTo("/profile/internal/profile")).willReturn(ok("profile-internal-leak")));
        // G5(任务 9.3 / 7.3):trade 对外下单可转发;两侧内部接口在 WireMock 上故意给出 200,
        // 一旦守卫失效,断言会看到 200/下游命中,而不是仅靠 404 兜底。
        downstream.stubFor(get(urlEqualTo("/trade/orders")).willReturn(ok("trade-ok")));
        downstream.stubFor(get(urlEqualTo("/trade/internal/items/i-1/reviews")).willReturn(ok("trade-internal-leak")));
        downstream.stubFor(post(urlEqualTo("/prod/internal/seckill/vouchers/v1/consume"))
                .willReturn(ok("prod-internal-leak")));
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
    void credRouteRewritesPathAndForwardsIdentityHeaders() {
        client.get().uri("/api/v1/cred/merchants")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("cred-ok");

        downstream.verify(getRequestedFor(urlEqualTo("/cred/merchants"))
                .withHeader("X-User-Id", equalTo("u1"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-User-Mfa", equalTo("false"))
                .withHeader("X-User-Jti", equalTo("j-1")));
    }

    @Test
    void assistRouteRewritesPathAndForwardsIdentityHeaders() {
        client.post().uri("/api/v1/assist/chat")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("assist-ok");

        downstream.verify(postRequestedFor(urlEqualTo("/assist/chat"))
                .withHeader("X-User-Id", equalTo("u1"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-User-Mfa", equalTo("false"))
                .withHeader("X-User-Jti", equalTo("j-1")));
    }

    @Test
    void aicoreRouteRewritesPathAndForwardsIdentityHeaders() {
        client.get().uri("/api/v1/aicore/tasks/t-1")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("aicore-ok");

        downstream.verify(getRequestedFor(urlEqualTo("/aicore/tasks/t-1"))
                .withHeader("X-User-Id", equalTo("u1"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-User-Mfa", equalTo("false"))
                .withHeader("X-User-Jti", equalTo("j-1")));
    }

    @Test
    void profileRouteRewritesPathAndForwardsIdentityHeaders() {
        // 预热:首次经网关转发到 WireMock 的 DNS/客户端初始化可能超过 1s 档超时,
        // 先用已接入的 cred 路由完成预热,避免把环境冷启动误判为画像路由不可达。
        client.get().uri("/api/v1/cred/merchants")
                .header("Authorization", "Bearer " + jwt())
                .exchange().expectBody(String.class);

        client.get().uri("/api/v1/profile/me")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("profile-ok");

        downstream.verify(getRequestedFor(urlEqualTo("/profile/me"))
                .withHeader("X-User-Id", equalTo("u1"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-User-Mfa", equalTo("false"))
                .withHeader("X-User-Jti", equalTo("j-1")));
    }

    /**
     * 任务 9.3 spec「交易服务就绪后路由可用」:有效 JWT 下 GET /api/v1/trade/orders 被改写为
     * /trade/orders 转发到 TRADE(8087 档,测试以 WireMock 覆盖),身份四头原样注入。
     */
    @Test
    void tradeRouteRewritesPathAndForwardsIdentityHeaders() {
        client.get().uri("/api/v1/trade/orders")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("trade-ok");

        downstream.verify(getRequestedFor(urlEqualTo("/trade/orders"))
                .withHeader("X-User-Id", equalTo("u1"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-User-Mfa", equalTo("false"))
                .withHeader("X-User-Jti", equalTo("j-1")));
    }

    @Test
    void implementedServicesRejectRequestsWithoutBearerToken() {
        client.get().uri("/api/v1/cred/merchants")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);
        client.post().uri("/api/v1/assist/chat")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);
        client.get().uri("/api/v1/aicore/tasks/t-1")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);
        client.get().uri("/api/v1/profile/me")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);
        // 任务 9.3:TRADE 就绪后同样受 JWT 链保护(trade 路由可达 ≠ 免鉴权)
        client.get().uri("/api/v1/trade/orders")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);

        downstream.verify(0, anyRequestedFor(urlEqualTo("/cred/merchants")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/assist/chat")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/aicore/tasks/t-1")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/profile/me")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/trade/orders")));
    }

    /**
     * spec「经网关调用 CIVIC」:civic 已随裁剪移除,即使带有效 JWT 也必须 404 + 3006,
     * 请求不得到达任何实例(「路由清单中不出现该条目」由本类末的 8 条 id 断言兜住)。
     */
    @Test
    void prunedCivicPrefixReturns404AndNeverForwards() {
        client.get().uri("/api/v1/civic/posts")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo(3006);

        downstream.verify(0, anyRequestedFor(urlEqualTo("/civic/posts")));
    }

    @Test
    void internalPathsAreBlockedWith404AndNeverForwarded() {
        assertBlocked(client.get().uri("/api/v1/assist/internal/metrics"), "/assist/internal/metrics");
        assertBlocked(client.post().uri("/api/v1/aicore/kitchen/anomalies"), "/aicore/kitchen/anomalies");
        assertBlocked(client.post().uri("/api/v1/aicore/risk/scan"), "/aicore/risk/scan");
        assertBlocked(client.post().uri("/api/v1/aicore/habit/summarize"), "/aicore/habit/summarize");
        // 任务 6.2:PROFILE 对外路由开放后,内部端点仍按入口原始路径命中守卫并 404+3006
        assertBlocked(client.get().uri("/api/v1/profile/internal/profile"), "/profile/internal/profile");
        // spec「PROFILE 与 DELIVERY 内部接口同样被守卫」:DELIVERY 内部接口同样不经路由转发
        assertBlocked(client.get().uri("/api/v1/delivery/internal/orders"), "/delivery/internal/orders");
    }

    /**
     * 任务 7.3:TRADE 内部评价读(/api/v1/trade/internal/**)已登记 gateway.internal-paths,
     * 经网关命中即 404+3006,且不得到达下游实例。
     */
    @Test
    void tradeInternalReviewPathReturns404AndNeverForwards() {
        assertBlocked(client.get().uri("/api/v1/trade/internal/items/i-1/reviews"),
                "/trade/internal/items/i-1/reviews");
    }

    /**
     * 任务 7.3 追加(8.1 验收缺口):PROD 内部凭证核销 C-18 的 /api/v1/prod/internal/** 必须经网关
     * 不可达——404+3006 且不转发下游;服务侧 X-Internal-Token 401 只是兜底,不作为网关放行的理由。
     */
    @Test
    void prodInternalSeckillConsumePathReturns404AndNeverForwards() {
        assertBlocked(client.post().uri("/api/v1/prod/internal/seckill/vouchers/v1/consume"),
                "/prod/internal/seckill/vouchers/v1/consume");
    }

    private void assertBlocked(WebTestClient.RequestHeadersSpec<?> spec, String downstreamPath) {
        spec.header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo(3006);
        downstream.verify(0, anyRequestedFor(urlEqualTo(downstreamPath)));
    }

    @Test
    void credRouteTimeoutReturns504With5002() {
        client.get().uri("/api/v1/cred/slow")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isEqualTo(504)
                .expectBody()
                .jsonPath("$.code").isEqualTo(5002);
    }

    @Test
    void tradeSlowWithinThreeSecondTimeoutReturns200WhenTimeLimiterDisabled() {
        client.get().uri("/api/v1/trade/slow-1500")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("slow-within-timeout");
    }

    @Test
    void credSlow1500Returns504With5002AfterRevertTo1000ms() {
        client.get().uri("/api/v1/cred/slow-1500")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isEqualTo(504)
                .expectBody()
                .jsonPath("$.code").isEqualTo(5002);
    }

    @Test
    @SuppressWarnings("unchecked")
    void routesExposeImplementedServicesWithPerRouteTimeoutAndCircuitBreaker() {
        Map<String, RouteDefinition> definitions = routeDefinitionLocator.getRouteDefinitions()
                .collectMap(RouteDefinition::getId)
                .block();

        assertThat(definitions).containsKeys("acc", "cred", "assist", "aicore",
                "delivery", "prod", "trade", "profile");
        assertThat(definitions.get("acc").getMetadata()).containsEntry("timeout", 1000);
        assertThat(definitions.get("cred").getMetadata()).containsEntry("timeout", 1000);
        assertThat(definitions.get("assist").getMetadata()).containsEntry("timeout", 5000);
        assertThat(definitions.get("aicore").getMetadata()).containsEntry("timeout", 5000);
        assertThat(definitions.get("delivery").getMetadata()).containsEntry("timeout", 1000);
        assertThat(definitions.get("prod").getMetadata()).containsEntry("timeout", 1000);
        assertThat(definitions.get("trade").getMetadata()).containsEntry("timeout", 3000);
        assertThat(definitions.get("profile").getMetadata()).containsEntry("timeout", 1000);
        assertThat(circuitBreakerName(definitions.get("acc"))).isEqualTo("accCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("cred"))).isEqualTo("credCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("assist"))).isEqualTo("assistCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("aicore"))).isEqualTo("aicoreCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("trade"))).isEqualTo("tradeCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("profile"))).isEqualTo("profileCircuitBreaker");
        // spec「路由目标按环境覆盖」:GATEWAY_PROFILE_URI 覆盖后目标即 WireMock 地址
        assertThat(definitions.get("profile").getUri().toString())
                .isEqualTo("http://localhost:" + downstream.port());

        client.get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.routes.length()").isEqualTo(8)
                .jsonPath("$.routes[*].id").value(ids -> assertThat((List<String>) ids)
                        .containsExactlyInAnyOrder("acc", "cred", "assist", "aicore",
                                "delivery", "prod", "trade", "profile"));
    }

    /**
     * 任务 9.3:内网来源(测试直连 127.0.0.1 端口)读取 /gateway/routes,trade 条目 ready=true;
     * 同时断言真实路由元数据已翻为 true,避免「运维视图与路由配置不一致」。
     */
    @Test
    @SuppressWarnings("unchecked")
    void tradeReadyFlagIsTrueForInternalSource() {
        Map<String, Object> body = client.get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody(Map.class)
                .returnResult().getResponseBody();
        assertThat(body).isNotNull();

        List<Map<String, Object>> routes = (List<Map<String, Object>>) body.get("routes");
        Map<String, Object> trade = routes.stream()
                .filter(route -> "trade".equals(route.get("id")))
                .findFirst()
                .orElseThrow(() -> new AssertionError("/gateway/routes 缺少 trade 条目"));
        assertThat(trade.get("ready")).as("trade 条目就绪标记").isEqualTo(true);
        assertThat(trade.get("timeout")).as("trade 路由超时保持 3s").isEqualTo(3000);

        Map<String, RouteDefinition> definitions = routeDefinitionLocator.getRouteDefinitions()
                .collectMap(RouteDefinition::getId)
                .block();
        assertThat(definitions).isNotNull();
        assertThat(definitions.get("trade").getMetadata()).containsEntry("ready", true);
    }

    /**
     * 任务 9.1(implement-delivery-realtime D13):内网来源读取 /gateway/routes,delivery 条目 ready=true;
     * 同时断言真实路由元数据已翻为 true,避免「运维视图与路由配置不一致」。
     * 内部端点 /api/v1/delivery/internal/** 仍由 {@link #internalPathsAreBlockedWith404AndNeverForwarded()} 兜住。
     */
    @Test
    @SuppressWarnings("unchecked")
    void deliveryReadyFlagIsTrueForInternalSource() {
        Map<String, Object> body = client.get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody(Map.class)
                .returnResult().getResponseBody();
        assertThat(body).isNotNull();

        List<Map<String, Object>> routes = (List<Map<String, Object>>) body.get("routes");
        Map<String, Object> delivery = routes.stream()
                .filter(route -> "delivery".equals(route.get("id")))
                .findFirst()
                .orElseThrow(() -> new AssertionError("/gateway/routes 缺少 delivery 条目"));
        assertThat(delivery.get("ready")).as("delivery 条目就绪标记").isEqualTo(true);
        assertThat(delivery.get("timeout")).as("delivery 路由超时保持 1s").isEqualTo(1000);

        Map<String, RouteDefinition> definitions = routeDefinitionLocator.getRouteDefinitions()
                .collectMap(RouteDefinition::getId)
                .block();
        assertThat(definitions).isNotNull();
        assertThat(definitions.get("delivery").getMetadata()).containsEntry("ready", true);
    }

    private String circuitBreakerName(RouteDefinition definition) {
        List<FilterDefinition> filters = definition.getFilters();
        assertThat(filters).isNotNull();
        return filters.stream()
                .filter(filter -> "CircuitBreaker".equals(filter.getName()))
                .map(filter -> filter.getArgs().get("name"))
                .findFirst()
                .orElse(null);
    }
}
