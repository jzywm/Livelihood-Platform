package com.msz.gateway;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.msz.gateway.auth.TestJwt;
import com.msz.gateway.ops.GatewayFallbackController;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

import java.time.Duration;
import java.util.Map;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

/**
 * W119 回归:POST 请求触发路由超时后,经 {@code fallbackUri: forward:/gateway-fallback}
 * 进入降级端点时必须仍返回 504+5002,不能因 fallback 端点只映射 GET 而变成 405+5000。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "gateway.store=memory",
                "gateway.auth.jwt-secret=" + TestSecrets.FIXTURE_SECRET,
                "gateway.rate-limit.ip.capacity=10000",
                "gateway.rate-limit.read.capacity=10000"
        })
class GatewayFallbackHttpMethodIntegrationTest {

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

    private WebTestClient client;

    @BeforeEach
    void setUp() {
        client = WebTestClient.bindToServer().baseUrl("http://localhost:" + port)
                .responseTimeout(Duration.ofSeconds(20)).build();
        downstream.resetAll();
        // 下游固定延迟 1500ms,大于 ACC 路由 metadata.timeout=1000ms,稳定触发 TimeoutFilter
        downstream.stubFor(post("/acc/slow")
                .willReturn(aResponse().withFixedDelay(1500).withStatus(200).withBody("late")));
        downstream.stubFor(get("/acc/slow")
                .willReturn(aResponse().withFixedDelay(1500).withStatus(200).withBody("late")));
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
    void getRouteTimeoutReturns504With5002() {
        client.get().uri("/api/v1/acc/slow")
                .header("Authorization", "Bearer " + jwt())
                .exchange()
                .expectStatus().isEqualTo(504)
                .expectHeader().doesNotExist(GatewayFallbackController.FALLBACK_HEADER)
                .expectBody()
                .jsonPath("$.code").isEqualTo(5002);
    }

    @Test
    void postRouteTimeoutReturns504With5002InsteadOf405() {
        client.post().uri("/api/v1/acc/slow")
                .header("Authorization", "Bearer " + jwt())
                .header("Content-Type", "application/json")
                .bodyValue("{}")
                .exchange()
                .expectStatus().isEqualTo(504)
                .expectHeader().doesNotExist(GatewayFallbackController.FALLBACK_HEADER)
                .expectBody()
                .jsonPath("$.code").isEqualTo(5002);
    }
}
