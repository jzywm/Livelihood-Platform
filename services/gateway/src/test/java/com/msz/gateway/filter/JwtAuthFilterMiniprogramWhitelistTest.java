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
 * 任务 2.2 验证(变更 add-miniprogram-session-endpoints,design D4 及裁决注):
 * 小程序登录/换发两条子路径由**一条路径段前缀**放行(无短 token 可达,不被 401 拦),
 * 且前缀后直接缀字母的形似路径不蹭白名单;新条目也 MUST NOT 被放宽成
 * {@code /api/v1/acc/auth/} 式宽放行(域内其他非会话路径仍受保护)。
 *
 * <p>白名单不写死在用例里,而是从真实 {@code src/main/resources/application.yml} 绑定,
 * 保证「配置项被删掉/写错」时用例直接失败(与 {@code JwtAuthFilterTest#whitelistPathPassesWithoutToken}
 * 只测内存集合的口径互补)。</p>
 */
class JwtAuthFilterMiniprogramWhitelistTest {

    private static final String FIXTURE_SECRET = "test-gateway-secret";

    /** 小程序登录端点(无短 token 时的必经入口)。 */
    private static final String MINIPROGRAM_LOGIN = "/api/v1/acc/auth/miniprogram/login";
    /** 小程序换发端点(无短 token 时的必经入口)。 */
    private static final String MINIPROGRAM_REFRESH = "/api/v1/acc/auth/miniprogram/refresh";
    /** 白名单前缀本身(路径段前缀条目)。 */
    private static final String MINIPROGRAM_PREFIX = "/api/v1/acc/auth/miniprogram";
    /** 形似路径:前缀后直接缀字母,路径段边界不成立。 */
    private static final String LOOK_ALIKE_SUFFIX = "/api/v1/acc/auth/miniprogramX";
    /** 既有登录前缀(本次增量之前就在白名单内)。 */
    private static final String LOGIN_PREFIX = "/api/v1/acc/auth/login";

    private final GatewayErrorWebExceptionHandler errors =
            new GatewayErrorWebExceptionHandler(new ObjectMapper());
    private final EnvelopeResponses responses = new EnvelopeResponses(new ObjectMapper());

    /** 从真实 application.yml 读取 gateway.auth.whitelist(配置即被测对象的一部分)。 */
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
    void whitelistContainsSingleMiniprogramSegmentPrefix() throws Exception {
        Set<String> whitelist = configuredWhitelist();

        assertThat(whitelist).contains(MINIPROGRAM_PREFIX);
        // 一条前缀覆盖两条子路径:不写两条精确项(design D4)
        assertThat(whitelist).doesNotContain(MINIPROGRAM_LOGIN, MINIPROGRAM_REFRESH);
    }

    @Test
    void miniprogramLoginPassesWithoutToken() throws Exception {
        client(configuredWhitelist())
                .post().uri(MINIPROGRAM_LOGIN)
                .header("X-Request-Id", "t-mp-login")
                .exchange()
                .expectStatus().isOk()
                // 白名单短路:过滤器未注入任何身份头(null|...|null)→ 是放行而非凭 token 通过
                .expectBody(String.class)
                .value(body -> assertThat(body).isEqualTo("null|null|null|null"));
    }

    @Test
    void miniprogramRefreshPassesWithoutToken() throws Exception {
        client(configuredWhitelist())
                .post().uri(MINIPROGRAM_REFRESH)
                .header("X-Request-Id", "t-mp-refresh")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .value(body -> assertThat(body).isEqualTo("null|null|null|null"));
    }

    @Test
    void lookAlikeSuffixPathDoesNotRideWhitelist() throws Exception {
        // 路径段边界:miniprogramX 不是 miniprogram 的子路径
        client(configuredWhitelist())
                .get().uri(LOOK_ALIKE_SUFFIX)
                .header("X-Request-Id", "t-mp-x")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo(2001)
                .jsonPath("$.traceId").isEqualTo("t-mp-x");
    }

    @Test
    void newPrefixDoesNotWidenToWholeAuthDomain() throws Exception {
        Set<String> whitelist = configuredWhitelist();
        // 「未放宽」的实质证据:白名单里没有更短的 /api/v1/acc/auth 条目
        // (存在它即等于整域放行,与只放行小程序两条子路径安全性质完全不同)
        assertThat(whitelist).doesNotContain("/api/v1/acc/auth", "/api/v1/acc/auth/");
        // 域内非会话路径不在小程序条目之下,鉴权链照旧拦住(401 + 2001)
        assertThat(RequestPaths.matchesPrefix("/api/v1/acc/auth/other", MINIPROGRAM_PREFIX)).isFalse();
        client(whitelist)
                .get().uri("/api/v1/acc/auth/other")
                .header("X-Request-Id", "t-mp-scope")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo(2001);
    }

    @Test
    void loginSubPathIsNotCoveredByMiniprogramPrefix() throws Exception {
        // 负向边界:小程序前缀不得匹配「login 下面再挂 miniprogram」这种倒置路径
        assertThat(RequestPaths.matchesPrefix("/api/v1/acc/auth/login/miniprogram", MINIPROGRAM_PREFIX))
                .isFalse();
        // 命中它的是既有的 login 前缀:段边界前缀本就把子路径一并放行,本次增量之前即如此
        assertThat(RequestPaths.matchesPrefix("/api/v1/acc/auth/login/miniprogram", LOGIN_PREFIX))
                .isTrue();
        /*
         * 该路径由既有的 /api/v1/acc/auth/login 前缀放行属**既定语义**(本次增量既不放宽也不收紧),
         * 修订后的 2.2 不以它为负向断言;此处只固化「未被新的小程序前缀吞掉」这一可验证边界。
         */
        client(configuredWhitelist())
                .post().uri("/api/v1/acc/auth/login/miniprogram")
                .exchange()
                .expectStatus().isOk();
    }
}