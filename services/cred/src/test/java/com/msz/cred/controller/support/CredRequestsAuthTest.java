package com.msz.cred.controller.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/**
 * {@link CredRequests} 鉴权上下文读取（design D6）：缺上下文 / 账户号空白 → 2001；属性名与过滤器逐字一致。
 */
class CredRequestsAuthTest {

    @Test
    void missingAuthContextThrows2001() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");

        assertUnauthorized(() -> CredRequests.authContext(request));
        assertUnauthorized(() -> CredRequests.accountId(request));
    }

    @Test
    void blankOrMissingAccountIdInContextThrows2001() {
        MockHttpServletRequest blank = requestWithContext(new AuthContext("   ", Role.MERCHANT, false, null));
        MockHttpServletRequest missing = requestWithContext(new AuthContext(null, Role.MERCHANT, false, null));

        assertUnauthorized(() -> CredRequests.authContext(blank));
        assertUnauthorized(() -> CredRequests.authContext(missing));
    }

    @Test
    void foreignAttributeTypeThrows2001() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        request.setAttribute(CredRequests.ATTR_AUTH_CONTEXT, "not-an-auth-context");

        assertUnauthorized(() -> CredRequests.authContext(request));
    }

    @Test
    void readsContextIncludingAccountIdAndIdentityFacts() {
        AuthContext context = new AuthContext("acc_1001", Role.MERCHANT, true, "jti-1");
        MockHttpServletRequest request = requestWithContext(context);

        assertThat(CredRequests.authContext(request)).isSameAs(context);
        assertThat(CredRequests.accountId(request)).isEqualTo("acc_1001");
    }

    @Test
    void attributeNameMatchesFilterConstant() {
        // 属性名是过滤器与控制器之间唯一约定点：两侧改名必须立刻红灯（G-04 禁止 import infrastructure，
        // 故主代码只能复述字面量，此处跨层断言逐字相等）。
        assertThat(CredRequests.ATTR_AUTH_CONTEXT).isEqualTo(TrustedHeaderAuthFilter.ATTR_AUTH_CONTEXT);
    }

    @Test
    void readsContextWrittenByTrustedHeaderFilter() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        request.addHeader(TrustedHeaderAuthFilter.USER_ID_HEADER, "acc_2002");
        request.addHeader(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR");
        request.addHeader(TrustedHeaderAuthFilter.USER_MFA_HEADER, "true");

        new TrustedHeaderAuthFilter().doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        assertThat(CredRequests.accountId(request)).isEqualTo("acc_2002");
        assertThatCode(() -> CredRequests.requireRegulator(request)).doesNotThrowAnyException();
    }

    private static MockHttpServletRequest requestWithContext(AuthContext context) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        request.setAttribute(CredRequests.ATTR_AUTH_CONTEXT, context);
        return request;
    }

    private static void assertUnauthorized(org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        assertThatThrownBy(call)
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.UNAUTHORIZED));
    }
}