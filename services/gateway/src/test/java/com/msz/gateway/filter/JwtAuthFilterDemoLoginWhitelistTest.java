package com.msz.gateway.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.gateway.auth.InMemoryRevocationStore;
import com.msz.gateway.auth.JwtVerifier;
import com.msz.gateway.error.EnvelopeResponses;
import com.msz.gateway.error.GatewayErrorWebExceptionHandler;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.MediaType;
import org.springframework.test.web.reactive.server.WebTestClient;
import org.springframework.web.server.WebHandler;
import reactor.core.publisher.Mono;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 演示登录经网关白名单增量验证（W87 ① / PRD34 2.x / 产品经理 #W98 裁决）：
 *
 * <ul>
 *   <li>只新增 {@code /api/v1/acc/auth/demo-login} 一条入口，无短 token 可达、不被网关 401；
 *       ACC 默认关闭时由其自身返回 404/3006，网关不改变该业务语义；</li>
 *   <li>按路径段边界匹配：{@code demo-loginX} 等形似路径不蹭白名单；</li>
 *   <li>不写成 {@code /api/v1/acc/auth} 之类宽前缀，{@code /api/v1/acc/profile} 等受保护接口仍 401；</li>
 *   <li>既有 captcha/register/realname/status/login/refresh/miniprogram 白名单不回归。</li>
 * </ul>
 *
 * <p>白名单从真实 {@code src/main/resources/application.yml} 绑定（配置本身是被测对象），
 * 与 {@link JwtAuthFilterMiniprogramWhitelistTest} 口径一致。</p>
 */
class JwtAuthFilterDemoLoginWhitelistTest {

    private static final String FIXTURE_SECRET = "test-gateway-secret";

    private static final String DEMO_LOGIN = "/api/v1/acc/auth/demo-login";
    private static final String DEMO_LOGIN_LOOK_ALIKE = "/api/v1/acc/auth/demo-loginX";
    private static final String PROTECTED_PROFILE = "/api/v1/acc/profile";
    private static final String PROTECTED_LOGOUT = "/api/v1/acc/auth/logout";

    private final GatewayErrorWebExceptionHandler errors =
            new GatewayErrorWebExceptionHandler(new ObjectMapper());
    private final EnvelopeResponses responses = new EnvelopeResponses(new ObjectMapper());

    /** 从真实 application.yml 读取 gateway.auth.whitelist（配置即被测对象的一部分）。 */
    private static Set<String> configuredWhitelist() throws Exception {
        var sources = new YamlPropertySourceLoader()
                .load("application", new ClassPathResource("application.yml"));
        List<String> whitelist = new Binder(ConfigurationPropertySources.from(sources))
                .bind("gateway.auth.whitelist", Bindable.listOf(String.class))
                .orElse(List.of());
        return Set.copyOf(whitelist);
    }

    private WebTestClient client(Set<String> whitelist) {
        JwtAuthFilter filter = new JwtAuthFilter(new JwtVerifier(), FIXTURE_SECRET,
                new InMemoryRevocationStore(), whitelist, responses);
        WebHandler app = exchange -> {
            var headers = exchange.getRequest().getHeaders();
            String body = headers.getFirst(JwtAuthFilter.USER_ID_HEADER) + "|"
                    + headers.getFirst(JwtAuthFilter.USER_ROLE_HEADER) + "|"
                    + headers.getFirst(JwtAuthFilter.USER_MFA_HEADER) + "|"
                    + headers.getFirst(JwtAuthFilter.USER_JTI_HEADER);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponse().getHeaders().setContentType(MediaType.TEXT_PLAIN);
            DataBuffer buffer = exchange.getResponse().bufferFactory().wrap(bytes);
            return exchange.getResponse().writeWith(Mono.just(buffer));
        };
        WebHandler chained = exchange -> new TraceIdFilter()
                .filter(exchange, ex -> filter.filter(ex, app::handle))
                .onErrorResume(e -> errors.handle(exchange, e));
        return WebTestClient.bindToWebHandler(chained).build();
    }

    @Test
    void whitelistContainsExactDemoLoginEntryAndNoBroadAuthPrefix() throws Exception {
        Set<String> whitelist = configuredWhitelist();

        assertThat(whitelist).contains(DEMO_LOGIN);
        // 未放宽成整个认证域或通配前缀
        assertThat(whitelist).doesNotContain(
                "/api/v1/acc/auth",
                "/api/v1/acc/auth/",
                "/api/v1/acc/auth/**",
                "/api/v1/acc/auth/demo-login/**");
    }

    @Test
    void demoLoginPassesWithoutToken() throws Exception {
        client(configuredWhitelist())
                .post().uri(DEMO_LOGIN)
                .header("X-Request-Id", "t-demo-login")
                .exchange()
                .expectStatus().isOk()
                // 白名单短路：过滤器未注入任何身份头（null|...|null），不是凭 token 通过
                .expectBody(String.class)
                .value(body -> assertThat(body).isEqualTo("null|null|null|null"));
    }

    @Test
    void lookAlikeDemoLoginXSuffixPathDoesNotRideWhitelist() throws Exception {
        // 路径段边界：demo-loginX 不是 demo-login 的子路径
        client(configuredWhitelist())
                .post().uri(DEMO_LOGIN_LOOK_ALIKE)
                .header("X-Request-Id", "t-demo-login-x")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo(2001)
                .jsonPath("$.traceId").isEqualTo("t-demo-login-x");
    }

    @Test
    void protectedPathsStillRequireToken() throws Exception {
        WebTestClient c = client(configuredWhitelist());

        c.get().uri(PROTECTED_PROFILE)
                .header("X-Request-Id", "t-profile")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo(2001)
                .jsonPath("$.traceId").isEqualTo("t-profile");

        // logout 刻意不在白名单（需有效短 token）
        c.post().uri(PROTECTED_LOGOUT)
                .header("X-Request-Id", "t-logout")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo(2001);
    }

    @Test
    void existingSessionWhitelistEntriesDoNotRegress() throws Exception {
        WebTestClient c = client(configuredWhitelist());
        List<String> paths = List.of(
                "/api/v1/acc/captcha",
                "/api/v1/acc/register",
                "/api/v1/acc/realname/status",
                "/api/v1/acc/auth/login",
                "/api/v1/acc/auth/refresh",
                "/api/v1/acc/auth/miniprogram/login",
                "/api/v1/acc/auth/miniprogram/refresh");

        for (String path : paths) {
            c.post().uri(path)
                    .header("X-Request-Id", "t-regression")
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody(String.class)
                    .value(body -> assertThat(body).isEqualTo("null|null|null|null"));
        }
    }
}
