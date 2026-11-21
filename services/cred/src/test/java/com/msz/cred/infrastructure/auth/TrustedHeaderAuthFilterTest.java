package com.msz.cred.infrastructure.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class TrustedHeaderAuthFilterTest {

    private final TrustedHeaderAuthFilter filter = new TrustedHeaderAuthFilter();

    @Test
    void rejectsMissingUserIdWith401And2001() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":2001");
    }

    @Test
    void regulatorHeaderReachesChainWithAuthContext() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants/audit");
        request.addHeader(TrustedHeaderAuthFilter.USER_ID_HEADER, "acc_1001");
        request.addHeader(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR");
        MockFilterChain chain = new MockFilterChain();
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isNotNull();
        AuthContext context = (AuthContext) request.getAttribute(TrustedHeaderAuthFilter.ATTR_AUTH_CONTEXT);
        assertThat(context).isNotNull();
        assertThat(context.role()).isEqualTo(Role.REGULATOR);
        assertThat(context.mfa()).isFalse();
    }

    @Test
    void parsesMfaAndJtiHeaders() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/score/mine");
        request.addHeader(TrustedHeaderAuthFilter.USER_ID_HEADER, "acc_1002");
        request.addHeader(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "MERCHANT");
        request.addHeader(TrustedHeaderAuthFilter.USER_MFA_HEADER, "true");
        request.addHeader(TrustedHeaderAuthFilter.USER_JTI_HEADER, "jti-1");

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        AuthContext context = (AuthContext) request.getAttribute(TrustedHeaderAuthFilter.ATTR_AUTH_CONTEXT);
        assertThat(context).isNotNull();
        assertThat(context.mfa()).isTrue();
        assertThat(context.jti()).isEqualTo("jti-1");
    }

    @Test
    void rejectsUnknownRoleWith403And2002() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        request.addHeader(TrustedHeaderAuthFilter.USER_ID_HEADER, "acc_1003");
        request.addHeader(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "EMPLOYER");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(response.getContentAsString()).contains("\"code\":2002");
    }

    @Test
    void skipsInternalScoreEndpoints() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/cred/score/events");
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(chain.getRequest()).isNotNull();
        assertThat(request.getAttribute(TrustedHeaderAuthFilter.ATTR_AUTH_CONTEXT)).isNull();
    }
}