package com.msz.prod.infrastructure.client;

import com.msz.common.web.TraceId;
import com.msz.prod.infrastructure.web.TraceIdSupport;
import org.springframework.http.HttpHeaders;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 出向请求头的唯一落点（design D6）：{@code X-Internal-Token} + traceId 透传。
 *
 * <p><b>内部 Token</b>：取值来自 {@code PROD_CRED_INTERNAL_TOKEN} / {@code PROD_AICORE_INTERNAL_TOKEN}
 * （E-20）。<b>未配置时不发该头</b>（空串、空白都视为未配置）——不伪造、不发送占位 Token。</p>
 *
 * <p><b>traceId</b>：从当前请求（{@code RequestContextHolder}）取网关透传的 {@code X-Request-Id}，
 * 经 {@link TraceIdSupport#propagate} 原样沿用；缺失 / 非法时不写该头（{@link TraceId#ABSENT} 即不写），
 * <b>不生成新 id</b>（生成职责唯一归网关）。非 Web 线程（定时任务、启动期）没有请求上下文，
 * 自然不发该头。</p>
 *
 * <p>本类无状态；两个客户端共用同一份头口径，避免「一个客户端发 Token、另一个漏发」。</p>
 */
final class ClientHeaders {

    /** 服务端间共享内部 Token 头（CRED / AICORE 同名）。 */
    static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    private ClientHeaders() {
    }

    /**
     * 按「Token 非空才发、traceId 非空才透传」写入请求头。
     *
     * @param headers       目标请求头（可写）
     * @param internalToken 内部 Token（允许 {@code null}/空白 = 不发）
     */
    static void apply(HttpHeaders headers, String internalToken) {
        if (internalToken != null && !internalToken.isBlank()) {
            headers.set(INTERNAL_TOKEN_HEADER, internalToken.trim());
        }
        String traceId = currentTraceId();
        if (!traceId.isEmpty()) {
            headers.set(TraceIdSupport.REQUEST_ID_HEADER, traceId);
        }
    }

    /** 当前请求的 traceId；无请求上下文（定时任务 / 单测直调）时返回空串。 */
    static String currentTraceId() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servletAttributes) {
            return TraceIdSupport.propagate(TraceIdSupport.of(servletAttributes.getRequest()));
        }
        return TraceId.ABSENT;
    }
}