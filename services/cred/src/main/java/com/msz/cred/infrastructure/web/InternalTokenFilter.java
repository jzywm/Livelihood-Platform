package com.msz.cred.infrastructure.web;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 服务端间内部 Token 校验组件：只覆盖 {@code /cred/score/events} 与
 * {@code /cred/score/supplier} 两个内部端点，校验 {@code X-Internal-Token}。
 *
 * <p>本变更不新增契约外端点，也不注册本过滤器；待 {@code implement-cred-service}
 * 落地两个服务端间接口时挂载。缺失/不匹配/未配置期望值一律 401 + 2001（fail-closed）。</p>
 */
public final class InternalTokenFilter extends OncePerRequestFilter {

    public static final String HEADER_NAME = "X-Internal-Token";

    private static final Set<String> INTERNAL_PATHS =
            Set.of("/cred/score/events", "/cred/score/supplier");

    private final String expectedToken;

    public InternalTokenFilter(String expectedToken) {
        this.expectedToken = expectedToken == null ? "" : expectedToken.trim();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !INTERNAL_PATHS.contains(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String actual = request.getHeader(HEADER_NAME);
        if (expectedToken.isEmpty() || actual == null || !expectedToken.equals(actual)) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json;charset=UTF-8");
            String traceId = TraceId.read(request.getHeader(TraceId.HEADER_NAME));
            response.getWriter().write(ErrorResponse.toJson(ErrorResponse.of(ErrorCode.UNAUTHORIZED, traceId)));
            return;
        }
        filterChain.doFilter(request, response);
    }
}