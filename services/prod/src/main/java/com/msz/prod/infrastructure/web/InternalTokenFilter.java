package com.msz.prod.infrastructure.web;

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
 * 服务端间内部 Token 校验：只守卫 {@code /prod/internal/**}，校验 {@code X-Internal-Token}。
 *
 * <p><b>路径规则</b>：前缀 {@value #INTERNAL_PATH_PREFIX}（本变更 8.1 的内部核销端点
 * {@code POST /prod/internal/seckill/vouchers/{voucher}/consume}）。用<b>前缀</b>而非枚举具体路径：
 * 后续内部端点复用同一守卫；前端接口（{@code /prod/items}、{@code /prod/seckill/**} …）不在前缀内，
 * 不受影响。</p>
 *
 * <p><b>fail-closed</b>：期望值未配置（空串）、请求头缺失或不匹配，一律 {@code 401 + 2001}
 * （{@link ErrorCode#UNAUTHORIZED}，与 C-13/C-17 的内部 Token 失败形态同码），响应体经
 * {@link ErrorResponse#toJson} 产出统一信封后直接返回，<b>不进入下游 {@code FilterChain}</b>——
 * 即不触达 Controller → application → Redis，不产生任何核销副作用。</p>
 *
 * <p><b>为什么不是 Bearer</b>：内部核销是服务端间通道（TRADE → PROD，直连不经网关），
 * {@code X-User-*} 与 {@code X-Internal-Token} 互不替代（design D12）。{@code gateway.internal-paths}
 * 已登记 {@code /api/v1/prod/internal/}（2026-11-29 闭环，网关命中即 {@code 404 + 3006}），本过滤器是
 * <b>第二道</b> fail-closed 守卫：即使请求绕过网关直达服务端口，无正确 Token 也一律 401、不进入核销。</p>
 *
 * <p><b>traceId 只读</b>：从请求头读取，缺失/非法时信封留空，不生成、不拒绝请求。</p>
 *
 * <p><b>落位</b>：{@code infrastructure/web/}（07 号 §五 第 5 条：{@code Filter} → infrastructure）；
 * 注册在 {@code config/ProdInternalFilterConfiguration}，本类不加 Spring 注解。</p>
 */
public final class InternalTokenFilter extends OncePerRequestFilter {

    /** 内部凭据头名（与 ACC / CRED / PROFILE 服务端间调用同口径）。 */
    public static final String HEADER_NAME = "X-Internal-Token";

    /** 内部路径前缀：本服务所有服务端间端点都以它开头。 */
    public static final String INTERNAL_PATH_PREFIX = "/prod/internal/";

    private final String expectedToken;

    /**
     * @param expectedToken 期望的内部 Token（{@code prod.internal-token} ← {@code PROD_INTERNAL_TOKEN}）；
     *                      空白即视为未配置，所有内部请求一律 401
     */
    public InternalTokenFilter(String expectedToken) {
        this.expectedToken = expectedToken == null ? "" : expectedToken.trim();
    }

    /** 只守卫 {@code /prod/internal/**} 前缀，其余路径直接放行（不进入本过滤器逻辑）。 */
    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return uri == null || !uri.startsWith(INTERNAL_PATH_PREFIX);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String actual = request.getHeader(HEADER_NAME);
        if (expectedToken.isEmpty() || actual == null || !expectedToken.equals(actual.trim())) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json;charset=UTF-8");
            String traceId = TraceId.read(request.getHeader(TraceId.HEADER_NAME));
            response.getWriter().write(ErrorResponse.toJson(ErrorResponse.of(ErrorCode.UNAUTHORIZED, traceId)));
            return;
        }
        filterChain.doFilter(request, response);
    }
}