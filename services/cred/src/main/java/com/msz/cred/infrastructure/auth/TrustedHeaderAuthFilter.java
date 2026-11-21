package com.msz.cred.infrastructure.auth;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 开发态身份过滤器：只信任网关同口径的四个身份头，不验 JWT。
 *
 * <p>受保护路径缺少 {@code X-User-Id} → 401 + 2001；角色缺失/未知 → 403 + 2002。
 * 服务端间接口（{@code /cred/score/events}、{@code /cred/score/supplier}）不走本过滤器，
 * 由内部 Token 组件校验。本过滤器只在 {@code dev} profile 注册，生产由网关负责鉴权。</p>
 */
public final class TrustedHeaderAuthFilter extends OncePerRequestFilter {

    public static final String USER_ID_HEADER = "X-User-Id";
    public static final String USER_ROLE_HEADER = "X-User-Role";
    public static final String USER_MFA_HEADER = "X-User-Mfa";
    public static final String USER_JTI_HEADER = "X-User-Jti";
    public static final String ATTR_AUTH_CONTEXT = "cred.authContext";

    private static final Set<String> INTERNAL_PATHS =
            Set.of("/cred/score/events", "/cred/score/supplier");

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return INTERNAL_PATHS.contains(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String accountId = request.getHeader(USER_ID_HEADER);
        if (accountId == null || accountId.isBlank()) {
            writeError(request, response, HttpServletResponse.SC_UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
            return;
        }
        Role role;
        try {
            role = Role.from(request.getHeader(USER_ROLE_HEADER));
        } catch (IllegalArgumentException e) {
            writeError(request, response, HttpServletResponse.SC_FORBIDDEN, ErrorCode.FORBIDDEN);
            return;
        }
        boolean mfa = "true".equalsIgnoreCase(request.getHeader(USER_MFA_HEADER));
        String jti = request.getHeader(USER_JTI_HEADER);
        request.setAttribute(ATTR_AUTH_CONTEXT, new AuthContext(accountId, role, mfa, jti));
        filterChain.doFilter(request, response);
    }

    private static void writeError(HttpServletRequest request, HttpServletResponse response,
                                   int status, int code) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        String traceId = TraceId.read(request.getHeader(TraceId.HEADER_NAME));
        response.getWriter().write(ErrorResponse.toJson(ErrorResponse.of(code, traceId)));
    }
}