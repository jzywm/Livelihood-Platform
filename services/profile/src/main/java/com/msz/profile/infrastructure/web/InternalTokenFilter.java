package com.msz.profile.infrastructure.web;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 服务端间内部 Token 校验：只守卫 {@code /profile/internal/**}，校验 {@code X-Internal-Token}。
 *
 * <p><b>路径规则</b>：前缀 {@value #INTERNAL_PATH_PREFIX}（design D4 的内部读契约
 * {@code /profile/internal/profile}，GET + POST 同路径）。前缀而非枚举具体路径，后续内部端点
 * 复用同一守卫；前端接口（{@code /profile/me}、{@code /profile/audit} …）不在前缀内，不受影响。</p>
 *
 * <p><b>fail-closed</b>：期望值未配置（空串）、请求头缺失或不匹配，一律 401 + 2001，响应体经
 * {@link ErrorResponse#toJson} 产出统一信封，直接返回、不进入下游 {@code FilterChain}
 * （即不触达 Controller → application → repository，不产生任何读写）。</p>
 *
 * <p><b>traceId 只读</b>：从请求头读取，缺失/非法时信封留空，不生成、不拒绝。</p>
 *
 * <p><b>落位</b>：{@code infrastructure/web/}（07 号 §五 第 5 条：{@code Filter} → infrastructure）；
 * 注册在 {@code config/ProfileFilterConfiguration}，不在本类加 Spring 注解。</p>
 */
public final class InternalTokenFilter extends OncePerRequestFilter {

    /** 内部凭据头名（与 ACC / CRED 服务端间调用同口径）。 */
    public static final String HEADER_NAME = "X-Internal-Token";

    /** 内部路径前缀：本服务所有服务端间端点都以它开头。 */
    public static final String INTERNAL_PATH_PREFIX = "/profile/internal/";

    private final String expectedToken;

    public InternalTokenFilter(String expectedToken) {
        this.expectedToken = expectedToken == null ? "" : expectedToken.trim();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith(INTERNAL_PATH_PREFIX);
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