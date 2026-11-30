package com.msz.trade.infrastructure.client;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import org.springframework.http.HttpHeaders;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 出向请求头的唯一落点（design D11 / Ruling 5）：内部 Token、身份头透传与 traceId 沿用一个口径。
 *
 * <p><b>两类调用、两套头</b>：</p>
 * <ul>
 *   <li>{@link #applyInternal(HttpHeaders, String)}：CRED / PROFILE 的<b>服务端间内部接口</b>，
 *       发 {@code X-Internal-Token}（E-44，一个变量两用；空白视为未配置、不发头，不伪造占位值），
 *       并透传 {@code X-Request-Id}；</li>
 *   <li>{@link #applyPublicUser(HttpHeaders)}：PROD 商品读是<b>公开 operation</b>（E-43），
 *       <b>不带</b>内部 Token；有调用上下文时透传 {@code X-User-Id} / {@code X-User-Role} /
 *       {@code X-User-Mfa}（网关注入的信任头，同 C-15 先例），并透传 {@code X-Request-Id}。</li>
 * </ul>
 *
 * <p><b>没有上下文就不带</b>：定时任务 / 单测直调时 {@link RequestContextHolder} 为空，
 * 身份头与 traceId 一律不写——不生成新 traceId（生成职责唯一归网关，{@link TraceId}），
 * 不伪造身份。</p>
 *
 * <p><b>头值白名单</b>：透传的身份头值只接受 {@link #SAFE_VALUE}（字母/数字/点/下划线/连字符），
 * 防 CRLF 头注入；不合法即丢弃该头，不抛异常（读路径不应因一个坏头失败）。
 * 内部 Token 是 secret，不做白名单裁剪。</p>
 */
final class OutboundHeaders {

    /** 服务端间共享内部 Token 头（E-44；CRED / PROFILE 同名校验）。 */
    static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 网关注入的身份头（D12 / JwtAuthFilter）。 */
    static final String USER_ID_HEADER = "X-User-Id";

    /** 网关注入的角色头。 */
    static final String USER_ROLE_HEADER = "X-User-Role";

    /** 网关注入的 MFA 头（放款类敏感操作只认 {@code "true"}）。 */
    static final String USER_MFA_HEADER = "X-User-Mfa";

    /** 透传身份头的合法值（防头注入；网关产出的值均落在此集合内）。 */
    private static final Pattern SAFE_VALUE = Pattern.compile("[A-Za-z0-9._-]{1,128}");

    private OutboundHeaders() {
    }

    /**
     * 内部接口的头：{@code X-Internal-Token}（非空才发）+ traceId。
     *
     * @param headers       目标请求头（可写）
     * @param internalToken 内部 Token（允许 {@code null}/空白 = 不发）
     */
    static void applyInternal(HttpHeaders headers, String internalToken) {
        if (internalToken != null && !internalToken.isBlank()) {
            headers.set(INTERNAL_TOKEN_HEADER, internalToken.trim());
        }
        applyTraceId(headers);
    }

    /**
     * 公开 operation 的头：透传网关身份头（有上下文才发）+ traceId，<b>不发</b>内部 Token。
     *
     * @param headers 目标请求头（可写）
     */
    static void applyPublicUser(HttpHeaders headers) {
        HttpServletRequest request = currentRequest();
        if (request != null) {
            copyIdentity(headers, request, USER_ID_HEADER);
            copyIdentity(headers, request, USER_ROLE_HEADER);
            copyIdentity(headers, request, USER_MFA_HEADER);
        }
        applyTraceId(headers);
    }

    /** 透传一个身份头：缺失 / 空白 / 不合白名单时不写。 */
    private static void copyIdentity(HttpHeaders headers, HttpServletRequest request, String name) {
        String value = request.getHeader(name);
        if (value == null) {
            return;
        }
        String trimmed = value.trim();
        if (SAFE_VALUE.matcher(trimmed).matches()) {
            headers.set(name, trimmed);
        }
    }

    /** 透传当前请求的 traceId（合法值原样沿用；缺失/非法不写，不生成新 id）。 */
    private static void applyTraceId(HttpHeaders headers) {
        HttpServletRequest request = currentRequest();
        if (request == null) {
            return;
        }
        String traceId = TraceId.propagate(request.getHeader(TraceId.HEADER_NAME));
        if (!traceId.isEmpty()) {
            headers.set(TraceId.HEADER_NAME, traceId);
        }
    }

    /** 当前 Servlet 请求；非 Web 线程（定时任务 / 单测直调）返回 {@code null}。 */
    private static HttpServletRequest currentRequest() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        return attributes instanceof ServletRequestAttributes servlet ? servlet.getRequest() : null;
    }
}
