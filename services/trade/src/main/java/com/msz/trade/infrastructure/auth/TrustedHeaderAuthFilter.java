package com.msz.trade.infrastructure.auth;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import com.msz.trade.application.order.OrderActor;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 受信身份头过滤器（design D12 / Ruling 7）：只认网关注入的 {@code X-User-Id} / {@code X-User-Role} /
 * {@code X-User-Mfa}，不验 JWT（鉴权唯一入口是网关）。
 *
 * <p><b>fail-closed</b>：{@code /trade/**}（{@code /trade/internal/**} 除外）缺少
 * {@code X-User-Id} 或取值不是十进制账号号 → <b>直接</b> {@code 401 + 2001}，不进入下游链路
 * （因此不可能写库、不可能产生业务副作用）。角色不参与写操作放行判定（写操作只按「本人」判定，
 * 监管角色只读，spec 原文），故角色头只透传、不做白名单校验。</p>
 *
 * <p><b>为什么还要 controller 兜底</b>：{@code @WebMvcTest} 切片默认不注册 Servlet 过滤器，controller
 * 用同一口径从请求头兜底解析（见 {@code OrderCommandController}），两处行为一致、不互相依赖。</p>
 *
 * <p><b>响应体</b>：与 {@code GlobalExceptionHandler} 同形（{@link ErrorResponse#toJson}，
 * 键序 code/message/data/traceId/timestamp，{@code data=null}），不含任何业务字段。</p>
 */
public final class TrustedHeaderAuthFilter extends OncePerRequestFilter {

    /** 网关注入的账号号头（与 {@code _common}/gateway 同名）。 */
    public static final String USER_ID_HEADER = "X-User-Id";

    /** 网关注入的六方角色头。 */
    public static final String USER_ROLE_HEADER = "X-User-Role";

    /** 网关注入的 MFA 头（判定必须逐字 "true"，与 {@link OrderActor#mfaGranted} 同一份口径）。 */
    public static final String USER_MFA_HEADER = "X-User-Mfa";

    /** 本过滤器覆盖的路径前缀（网关转发后的服务内形态）。 */
    static final String PROTECTED_PREFIX = "/trade/";

    /** 服务端间内部路径前缀：由内部 Token 守卫，不走本过滤器。 */
    static final String INTERNAL_PREFIX = "/trade/internal/";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        if (uri == null || !uri.startsWith(PROTECTED_PREFIX)) {
            return true;
        }
        return uri.startsWith(INTERNAL_PREFIX);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        OrderActor actor = resolveActor(request);
        if (actor == null) {
            writeError(request, response);
            return;
        }
        request.setAttribute(OrderActor.REQUEST_ATTRIBUTE, actor);
        filterChain.doFilter(request, response);
    }

    /**
     * 从请求头解析身份；缺失或账号号非法返回 {@code null}（调用方写 401）。
     *
     * @param request 当前请求
     * @return 身份上下文，或 {@code null}
     */
    static OrderActor resolveActor(HttpServletRequest request) {
        String rawId = request.getHeader(USER_ID_HEADER);
        if (rawId == null || rawId.isBlank()) {
            return null;
        }
        long userId;
        try {
            userId = Long.parseLong(rawId.trim());
        } catch (NumberFormatException e) {
            return null;
        }
        String role = request.getHeader(USER_ROLE_HEADER);
        boolean mfa = OrderActor.mfaGranted(request.getHeader(USER_MFA_HEADER));
        return new OrderActor(userId, role == null ? "" : role.trim(), mfa);
    }

    private static void writeError(HttpServletRequest request, HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json;charset=UTF-8");
        String traceId = TraceId.read(request.getHeader(TraceId.HEADER_NAME));
        response.getWriter().write(ErrorResponse.toJson(ErrorCode.UNAUTHORIZED, traceId, null));
    }
}