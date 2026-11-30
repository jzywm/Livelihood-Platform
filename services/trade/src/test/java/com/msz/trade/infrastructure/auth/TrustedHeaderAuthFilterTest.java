package com.msz.trade.infrastructure.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderActor;
import jakarta.servlet.ServletException;
import java.io.IOException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/**
 * 身份过滤器的单测（Ruling 7）：{@code /trade/**} 缺 {@code X-User-Id} → {@code 401 + 2001}，
 * 且<b>不进入下游链路</b>；有身份则把 {@link OrderActor} 写进请求属性。
 *
 * <p>响应体形状与 {@code GlobalExceptionHandler} 一致（统一错误信封、{@code data=null}），
 * 因此缺身份时不可能泄漏任何业务字段。</p>
 */
@DisplayName("Ruling 7：TrustedHeaderAuthFilter（fail-closed 401 + 2001）")
class TrustedHeaderAuthFilterTest {

    private final TrustedHeaderAuthFilter filter = new TrustedHeaderAuthFilter();

    @Test
    @DisplayName("缺 X-User-Id → 401 + 2001，FilterChain 不被调用（不触库、不产生写入）")
    void missingUserIdIsRejectedWith401And2001() throws ServletException, IOException {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/trade/orders");
        request.addHeader("X-Request-Id", "trace-auth-401");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":" + ErrorCode.UNAUTHORIZED);
        assertThat(response.getContentAsString()).contains("\"data\":null");
        assertThat(response.getContentAsString()).contains("\"traceId\":\"trace-auth-401\"");
        assertThat(chain.getRequest()).as("未通过身份校验不得进入下游").isNull();
    }

    @Test
    @DisplayName("X-User-Id 非法（非十进制）→ 401 + 2001")
    void malformedUserIdIsRejected() throws ServletException, IOException {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/trade/orders/1/pay");
        request.addHeader("X-User-Id", "acc_1001");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(chain.getRequest()).isNull();
    }

    @Test
    @DisplayName("有身份 → 写入 OrderActor 请求属性并放行（角色/MFA 一并承载）")
    void validHeadersPopulateActorAndContinue() throws ServletException, IOException {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/trade/orders/1/pay");
        request.addHeader("X-User-Id", "1001");
        request.addHeader("X-User-Role", "CONSUMER");
        request.addHeader("X-User-Mfa", "true");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).as("校验通过后必须继续链路").isNotNull();
        Object attribute = request.getAttribute(OrderActor.REQUEST_ATTRIBUTE);
        assertThat(attribute).isInstanceOf(OrderActor.class);
        OrderActor actor = (OrderActor) attribute;
        assertThat(actor.userId()).isEqualTo(1001L);
        assertThat(actor.role()).isEqualTo("CONSUMER");
        assertThat(actor.mfa()).isTrue();
    }

    @Test
    @DisplayName("/health 与 /trade/internal/** 不经身份过滤器（探活与内部 Token 守卫各归各）")
    void unprotectedPathsAreSkipped() throws ServletException, IOException {
        for (String path : new String[]{"/health", "/trade/internal/items/item_1/reviews"}) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
            MockHttpServletResponse response = new MockHttpServletResponse();
            MockFilterChain chain = new MockFilterChain();

            filter.doFilter(request, response, chain);

            assertThat(chain.getRequest()).as(path + " 不应被身份过滤器拦截").isNotNull();
            assertThat(response.getStatus()).isEqualTo(200);
        }
    }
}