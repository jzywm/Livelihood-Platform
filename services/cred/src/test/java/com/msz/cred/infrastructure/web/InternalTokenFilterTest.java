package com.msz.cred.infrastructure.web;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class InternalTokenFilterTest {

    private final InternalTokenFilter filter = new InternalTokenFilter("secret-token");

    @Test
    void rejectsMissingTokenWith401And2001() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/cred/score/events");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("\"code\":2001");
    }

    @Test
    void rejectsWrongToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/cred/score/supplier");
        request.addHeader(InternalTokenFilter.HEADER_NAME, "wrong");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(401);
    }

    @Test
    void acceptsCorrectToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/cred/score/events");
        request.addHeader(InternalTokenFilter.HEADER_NAME, "secret-token");
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void doesNotFilterNonInternalPaths() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants");
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(chain.getRequest()).isNotNull();
    }
}