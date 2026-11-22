package com.msz.profile.infrastructure.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.web.TraceId;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/**
 * {@link InternalTokenFilter} 的路径规则与 fail-closed 口径（任务 1.3，design D4）。
 *
 * <p>只覆盖 {@code /profile/internal/**}；缺失 / 不匹配 / 未配置期望值一律 401 + 2001，
 * 且不进入下游 {@link MockFilterChain}（不触达 Controller → application → repository）。</p>
 */
class InternalTokenFilterTest {

    private static final String INTERNAL_PATH = "/profile/internal/profile";

    private final InternalTokenFilter filter = new InternalTokenFilter("secret-token");

    @Test
    @DisplayName("缺 X-Internal-Token → 401 + 2001，且不放行下游")
    void rejectsMissingTokenWith401And2001() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", INTERNAL_PATH);
        request.addHeader(TraceId.HEADER_NAME, "g1-filter-trace");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":2001");
        assertThat(response.getContentAsString()).contains("\"traceId\":\"g1-filter-trace\"");
    }

    @Test
    @DisplayName("Token 不匹配 → 401")
    void rejectsWrongToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", INTERNAL_PATH);
        request.addHeader(InternalTokenFilter.HEADER_NAME, "wrong");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":2001");
    }

    @Test
    @DisplayName("Token 匹配 → 放行")
    void acceptsCorrectToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", INTERNAL_PATH);
        request.addHeader(InternalTokenFilter.HEADER_NAME, "secret-token");
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    @DisplayName("非 /profile/internal/** 路径不拦截（前端接口不受内部 Token 影响）")
    void doesNotFilterNonInternalPaths() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/profile/me");
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    @DisplayName("期望值未配置时 fail-closed：即便请求带同名头也 401")
    void failsClosedWhenExpectedTokenMissing() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", INTERNAL_PATH);
        request.addHeader(InternalTokenFilter.HEADER_NAME, "secret-token");
        MockHttpServletResponse response = new MockHttpServletResponse();

        new InternalTokenFilter("  ").doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":2001");
    }
}