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
 * 2026-11-21 接入验证(CIVIC/ASSIST/AICORE 三条路由):
 * 路径重写、四头身份透传、内部接口守卫(404+3006 且下游零请求)、
 * 按路由超时(504+5002)、路由表四条与按路由命名的熔断实例。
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
        registry.add("GATEWAY_CIVIC_URI", () -> base);
        registry.add("GATEWAY_ASSIST_URI", () -> base);
        registry.add("GATEWAY_AICORE_URI", () -> base);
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
        downstream.stubFor(get(urlEqualTo("/civic/projects")).willReturn(ok("civic-ok")));
        downstream.stubFor(get(urlEqualTo("/civic/slow"))
                .willReturn(aResponse().withFixedDelay(2500).withBody("slow")));
        downstream.stubFor(post(urlEqualTo("/assist/chat")).willReturn(ok("assist-ok")));
        downstream.stubFor(get(urlEqualTo("/aicore/tasks/t-1")).willReturn(ok("aicore-ok")));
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
    void civicRouteRewritesPathAndForwardsIdentityHeaders() {
        client.get().uri("/api/v1/civic/projects")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("civic-ok");

        downstream.verify(getRequestedFor(urlEqualTo("/civic/projects"))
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
    void implementedServicesRejectRequestsWithoutBearerToken() {
        client.get().uri("/api/v1/civic/posts")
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

        downstream.verify(0, anyRequestedFor(urlEqualTo("/civic/posts")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/assist/chat")));
        downstream.verify(0, anyRequestedFor(urlEqualTo("/aicore/tasks/t-1")));
    }

    @Test
    void internalPathsAreBlockedWith404AndNeverForwarded() {
        assertBlocked(client.get().uri("/api/v1/assist/internal/metrics"), "/assist/internal/metrics");
        assertBlocked(client.post().uri("/api/v1/aicore/kitchen/anomalies"), "/aicore/kitchen/anomalies");
        assertBlocked(client.post().uri("/api/v1/aicore/risk/scan"), "/aicore/risk/scan");
        assertBlocked(client.post().uri("/api/v1/aicore/habit/summarize"), "/aicore/habit/summarize");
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
    void civicRouteTimeoutReturns504With5002() {
        client.get().uri("/api/v1/civic/slow")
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

        assertThat(definitions).containsKeys("acc", "civic", "assist", "aicore");
        assertThat(definitions.get("civic").getMetadata()).containsEntry("timeout", 1000);
        assertThat(definitions.get("assist").getMetadata()).containsEntry("timeout", 5000);
        assertThat(definitions.get("aicore").getMetadata()).containsEntry("timeout", 5000);
        assertThat(circuitBreakerName(definitions.get("civic"))).isEqualTo("civicCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("assist"))).isEqualTo("assistCircuitBreaker");
        assertThat(circuitBreakerName(definitions.get("aicore"))).isEqualTo("aicoreCircuitBreaker");

        client.get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.routes.length()").isEqualTo(4)
                .jsonPath("$.routes[*].id").value(ids -> assertThat((List<String>) ids)
                        .containsExactlyInAnyOrder("acc", "civic", "assist", "aicore"));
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