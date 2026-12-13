package com.msz.prod.infrastructure.client;

import com.msz.common.web.TraceId;
import com.msz.prod.infrastructure.web.TraceIdSupport;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 出向请求头的唯一落点（design D6 / P-50）：{@code X-Internal-Token} +
 * 调用方身份头（{@code X-User-Id} / {@code X-User-Role}）+ traceId 透传。
 *
 * <p><b>为什么在出向统一加身份头（P-50）</b>：CRED 的读 operation 按 C-15 要求携带
 * {@code X-User-Id} / {@code X-User-Role}（服务端间内部 Token <b>不能替代</b>身份头）；
 * 此前 PROD 只发 {@code X-Internal-Token}，CRED 回 {@code 401}，商品读链路被折成
 * {@code 504 + 5002}。身份头在本类<b>一次加全</b>，调用点不再逐个手拼。</p>
 *
 * <p><b>不伪造身份</b>：只有当入向请求确实带了非空白 {@code X-User-Id} / {@code X-User-Role}
 * 时才原样转发；缺失时<b>不发该头</b>（CRED 按既有口径 {@code 401}，本服务不生成、不猜值）。
 * 非 Web 线程（定时任务 / 启动期 / 单测直调）没有请求上下文，自然不发身份头。</p>
 *
 * <p><b>内部 Token</b>：取值来自 {@code PROD_CRED_INTERNAL_TOKEN} / {@code PROD_AICORE_INTERNAL_TOKEN}
 * / {@code PROD_INTERNAL_TOKEN}（E-20 / E-50）。<b>未配置时不发该头</b>（空串、空白都视为未配置）
 * ——不伪造、不发送占位 Token。</p>
 *
 * <p><b>traceId</b>：从当前请求（{@code RequestContextHolder}）取网关透传的 {@code X-Request-Id}，
 * 经 {@link TraceIdSupport#propagate} 原样沿用；缺失 / 非法时不写该头（{@link TraceId#ABSENT} 即不写），
 * <b>不生成新 id</b>（生成职责唯一归网关）。非 Web 线程（定时任务、启动期）没有请求上下文，
 * 自然不发该头。</p>
 *
 * <p>本类无状态；各客户端共用同一份头口径，避免「一个客户端发 Token、另一个漏发身份头」。</p>
 */
final class ClientHeaders {

    /** 服务端间共享内部 Token 头（CRED / AICORE / TRADE 同名）。 */
    static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 网关注入的调用方账户号（C-15；服务端间只转发、不伪造）。 */
    static final String USER_ID_HEADER = "X-User-Id";

    /** 网关注入的调用方角色（C-15；服务端间只转发、不伪造）。 */
    static final String USER_ROLE_HEADER = "X-User-Role";

    private ClientHeaders() {
    }

    /**
     * 按「Token 非空才发、身份头非空才转发、traceId 非空才透传」写入请求头。
     *
     * @param headers       目标请求头（可写）
     * @param internalToken 内部 Token（允许 {@code null}/空白 = 不发）
     */
    static void apply(HttpHeaders headers, String internalToken) {
        if (internalToken != null && !internalToken.isBlank()) {
            headers.set(INTERNAL_TOKEN_HEADER, internalToken.trim());
        }
        applyInboundIdentity(headers);
        String traceId = currentTraceId();
        if (!traceId.isEmpty()) {
            headers.set(TraceIdSupport.REQUEST_ID_HEADER, traceId);
        }
    }

    /**
     * 转发调用方身份头（P-50）：只转发入向真实存在的非空白值，缺失即不发。
     *
     * <p>单独抽方法便于单测直接断言「缺失不伪造」；调用点（CRED / AICORE / TRADE 客户端）
     * 仍只调用 {@link #apply(HttpHeaders, String)} 一处。</p>
     */
    private static void applyInboundIdentity(HttpHeaders headers) {
        HttpServletRequest request = currentRequest();
        if (request == null) {
            return;
        }
        forwardIfPresent(headers, USER_ID_HEADER, request.getHeader(USER_ID_HEADER));
        forwardIfPresent(headers, USER_ROLE_HEADER, request.getHeader(USER_ROLE_HEADER));
    }

    /** 非空白才写头；空白视为缺失（不发送空串头）。 */
    private static void forwardIfPresent(HttpHeaders headers, String name, String value) {
        if (value != null && !value.isBlank()) {
            headers.set(name, value.trim());
        }
    }

    /** 当前请求；无请求上下文（定时任务 / 单测直调）时返回 {@code null}。 */
    private static HttpServletRequest currentRequest() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servletAttributes) {
            return servletAttributes.getRequest();
        }
        return null;
    }

    /** 当前请求的 traceId；无请求上下文（定时任务 / 单测直调）时返回空串。 */
    static String currentTraceId() {
        HttpServletRequest request = currentRequest();
        return request == null ? TraceId.ABSENT : TraceIdSupport.propagate(TraceIdSupport.of(request));
    }
}