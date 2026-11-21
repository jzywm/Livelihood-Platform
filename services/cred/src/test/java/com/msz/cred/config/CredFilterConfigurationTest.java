package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import com.msz.cred.infrastructure.web.InternalTokenFilter;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/**
 * 任务 6.1：把既有 {@code InternalTokenFilter} 注册到两条服务端间端点（design D6）。
 *
 * <p>三组断言：
 * <ol>
 *   <li><b>行为</b>：正确 Token 放行到链路下游；错误 / 缺失 Token → 401，且响应体就是既有
 *       {@code InternalTokenFilter} 写出的统一信封（{@code code=2001}、{@code data=null}、
 *       {@code traceId} 只读不生成），不另造格式。</li>
 *   <li><b>注册性</b>：{@code urlPatterns} 恰好两条内部端点、派发类型只有 {@code REQUEST}、
 *       {@code order} 早于 {@code DevAuthConfiguration} 注册的身份过滤器。</li>
 *   <li><b>不触库（代理证据）</b>：Token 校验失败时下游 {@code FilterChain.doFilter} 从未被调用——
 *       请求不会进入 Controller → application → repository，故 {@code credit_score} 不可能被写入。</li>
 * </ol>
 *
 * <p>为什么不起 Spring 容器：CRED 的 {@code @SpringBootApplication} 依赖真实 Hikari / Flyway /
 * Lettuce 与 {@code CRED_CRYPTO_KEY} / {@code CRED_HMAC_KEY}（design D5 缺密钥启动即失败），
 * 切片测试会去装配 {@code CredConfiguration} 而必须连真实 MySQL / Redis。本组直接调用装配类暴露的
 * {@code @Bean} 方法，并以 {@code FilterRegistrationBean} 的公开读口断言注册结果（与
 * {@code acc} 的 {@code FilterRegistrationConfigTest} 同口径）。</p>
 */
class CredFilterConfigurationTest {

    /** 与 {@code CRED_INTERNAL_TOKEN} 同口径的期望值（测试内自造，非真实凭据）。 */
    private static final String INTERNAL_TOKEN = "s3cret-internal-token";

    /** 两条受内部 Token 保护的端点（design D6 / spec 服务端间 requirement）。 */
    private static final String EVENTS_PATH = "/cred/score/events";
    private static final String SUPPLIER_PATH = "/cred/score/supplier";

    /** 合法 traceId（1~64 位字母/数字/点/下划线/连字符，见 {@link TraceId}）。 */
    private static final String TRACE_ID = "6c1d0f2a-58b3_4a97.8e04";

    private static final ObjectMapper JSON = new ObjectMapper();

    private final CredFilterConfiguration configuration = new CredFilterConfiguration();

    // ---------------------------------------------------------------- 行为：三条

    @Test
    @DisplayName("正确 Token → 放行到链路下游（两个内部端点都通过）")
    void correctTokenIsPassedDownstream() throws Exception {
        for (String path : new String[] {EVENTS_PATH, SUPPLIER_PATH}) {
            MockFilterChain chain = new MockFilterChain();

            MockHttpServletResponse response =
                    invoke(filterWithToken(INTERNAL_TOKEN), path, INTERNAL_TOKEN, chain);

            assertThat(chain.getRequest())
                    .as("正确 Token 必须把请求交给下游 FilterChain（%s）", path)
                    .isNotNull();
            assertThat(response.getStatus()).as("放行时不写 401（%s）", path).isEqualTo(200);
            assertThat(response.getContentAsString()).as("放行时不写错误体（%s）", path).isEmpty();
        }
    }

    @Test
    @DisplayName("错误 Token → 401 + 2001（响应体沿用既有 ErrorResponse 信封）")
    void wrongTokenIsRejectedWith401() throws Exception {
        for (String path : new String[] {EVENTS_PATH, SUPPLIER_PATH}) {
            MockHttpServletResponse response =
                    invoke(filterWithToken(INTERNAL_TOKEN), path, "wrong-token", new MockFilterChain());

            assertUnauthorizedEnvelope(response, path);
        }
    }

    @Test
    @DisplayName("缺失 Token → 401 + 2001（响应体沿用既有 ErrorResponse 信封）")
    void missingTokenIsRejectedWith401() throws Exception {
        for (String path : new String[] {EVENTS_PATH, SUPPLIER_PATH}) {
            MockHttpServletResponse response =
                    invoke(filterWithToken(INTERNAL_TOKEN), path, null, new MockFilterChain());

            assertUnauthorizedEnvelope(response, path);
        }
    }

    // -------------------------------------------------- 不触库（代理证据）

    /**
     * 「不触库」的代理证据：校验失败时下游 {@code FilterChain.doFilter} 从未被调用。
     *
     * <p>链路是 {@code Filter → DispatcherServlet → Controller → application → repository}，
     * 下游链未被调用即意味着没有任何 Controller / 应用用例 / DAO 被执行，因而不可能产生
     * {@code credit_score} 的 {@code version} / {@code updated_at} 变化（spec Scenario
     * 「缺失内部 Token 被拒绝且不写库」）。本组不需要真实 DAO，故用 Mockito 的 {@code FilterChain}
     * mock 作为数据访问依赖的替身：只要它零交互，写库路径就不可能被走到。</p>
     */
    @Test
    @DisplayName("Token 校验失败不触库：下游 FilterChain.doFilter 从未被调用（缺失与不匹配都验）")
    void tokenFailureNeverInvokesDownstreamChainSoNoCreditScoreRowIsWritten() throws Exception {
        FilterChain chain = mock(FilterChain.class);
        InternalTokenFilter filter = filterWithToken(INTERNAL_TOKEN);

        invoke(filter, EVENTS_PATH, null, chain);
        invoke(filter, SUPPLIER_PATH, null, chain);
        invoke(filter, EVENTS_PATH, "wrong-token", chain);
        invoke(filter, SUPPLIER_PATH, "wrong-token", chain);
        invoke(filter, EVENTS_PATH, "", chain);

        verify(chain, never()).doFilter(any(), any());
        verifyNoInteractions(chain);
    }

    @Test
    @DisplayName("未配置 CRED_INTERNAL_TOKEN → fail-closed：仍 401，不退化为放行")
    void unconfiguredTokenFailsClosed() throws Exception {
        FilterChain chain = mock(FilterChain.class);
        InternalTokenFilter filter = filterWithToken("");

        MockHttpServletResponse response =
                invoke(filter, EVENTS_PATH, INTERNAL_TOKEN, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        verifyNoInteractions(chain);
    }

    // ---------------------------------------------------------------- 注册性

    @Test
    @DisplayName("注册性：urlPatterns 恰好两条内部端点（不多不少）")
    void registrationCoversExactlyTheTwoInternalEndpoints() {
        FilterRegistrationBean<InternalTokenFilter> registration = registration();

        assertThat(registration.getUrlPatterns())
                .as("只覆盖两个服务端间端点，不扩散到 /cred/* 其他前端接口")
                .containsExactlyInAnyOrder(EVENTS_PATH, SUPPLIER_PATH);
    }

    /**
     * 派发类型只看 {@code determineDispatcherTypes()}（容器实际生效的集合）。
     *
     * <p>不显式声明时 Spring Boot 对 {@code OncePerRequestFilter} 走「全部派发类型」启发式，
     * {@code FORWARD} / {@code ERROR} / {@code ASYNC} 会重入一次 Token 校验；因此断言生效集合
     * 只有 {@code REQUEST}（与 {@code acc} 的 {@code FilterRegistrationConfigTest} 同口径）。</p>
     */
    @Test
    @DisplayName("注册性：生效派发类型只有 REQUEST（显式声明，不依赖容器默认值）")
    void registrationServesRequestDispatchOnly() {
        assertThat(registration().determineDispatcherTypes())
                .containsExactly(DispatcherType.REQUEST);
    }

    /**
     * order 与身份过滤器对比：取 {@code DevAuthConfiguration} 的真实注册（只读调用，不改该类），
     * 断言内部 Token 过滤器排在它前面——内部端点没有 {@code X-User-*} 头，Token 必须先判。
     */
    @Test
    @DisplayName("注册性：order 早于身份过滤器（DevAuthConfiguration 的 order）")
    void registrationRunsBeforeIdentityFilter() {
        int internalOrder = registration().getOrder();
        int identityOrder = new DevAuthConfiguration()
                .trustedHeaderAuthFilterRegistration(new TrustedHeaderAuthFilter())
                .getOrder();

        assertThat(internalOrder).isEqualTo(CredFilterConfiguration.INTERNAL_TOKEN_FILTER_ORDER);
        assertThat(internalOrder)
                .as("内部 Token 过滤器 order(%d) 必须小于身份过滤器 order(%d)", internalOrder, identityOrder)
                .isLessThan(identityOrder);
    }

    // ---------------------------------------------------------------- 辅助

    private InternalTokenFilter filterWithToken(String token) {
        CredProperties properties = new CredProperties();
        properties.setInternalToken(token);
        return configuration.internalTokenFilter(properties);
    }

    private FilterRegistrationBean<InternalTokenFilter> registration() {
        return configuration.internalTokenFilterRegistration(filterWithToken(INTERNAL_TOKEN));
    }

    private static MockHttpServletResponse invoke(InternalTokenFilter filter, String path, String token,
                                                  FilterChain chain) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.addHeader(TraceId.HEADER_NAME, TRACE_ID);
        if (token != null) {
            request.addHeader(InternalTokenFilter.HEADER_NAME, token);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, chain);
        return response;
    }

    /** 401 响应体口径：与既有 {@code InternalTokenFilter} 写出的统一信封逐字段一致。 */
    private static void assertUnauthorizedEnvelope(MockHttpServletResponse response, String path)
            throws Exception {
        assertThat(response.getStatus()).as("缺失/不匹配 Token → 401（%s）", path).isEqualTo(401);
        assertThat(response.getContentType()).startsWith("application/json");

        JsonNode body = JSON.readTree(response.getContentAsByteArray());
        assertThat(body.get("code").asInt())
                .as("错误码沿用 2001（%s）", path)
                .isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(body.get("code").asInt()).isEqualTo(2001);
        assertThat(body.get("message").asText())
                .as("文案取共享码表，过滤器不自造（%s）", path)
                .isEqualTo(ErrorCode.message(ErrorCode.UNAUTHORIZED));
        assertThat(body.get("data").isNull()).as("data 为 null（%s）", path).isTrue();
        assertThat(body.get("traceId").asText())
                .as("traceId 只读不生成（%s）", path)
                .isEqualTo(TRACE_ID);
        assertThat(body.get("timestamp").asText().isEmpty())
                .as("信封带 timestamp（%s）", path)
                .isFalse();
        assertThat(body.size()).as("信封 5 个键，不增不减（%s）", path).isEqualTo(5);
        assertThat(new String(response.getContentAsByteArray(), StandardCharsets.UTF_8))
                .as("响应体是 ErrorResponse 产出的 JSON 文本（%s）", path)
                .startsWith("{\"code\":2001,\"message\":");
    }
}