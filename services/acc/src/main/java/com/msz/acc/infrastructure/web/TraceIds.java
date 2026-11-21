package com.msz.acc.infrastructure.web;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;

/**
 * traceId 取值（S5 / design D5）：servlet 侧的薄适配器，读取口径收敛到公共
 * {@link TraceId#read(String)}——请求头 {@code X-Request-Id} 合法则原样沿用，
 * 缺失/空白/不合法返回空串（{@link TraceId#ABSENT}）。
 *
 * <p>服务侧只读取、不生成：生成职责唯一归网关（两个生成点会产生「谁先生效」的歧义，
 * 破坏全链路可串链），因此本类不再产生任何 UUID。</p>
 */
public final class TraceIds {

    /** 与 gateway 及 {@link TraceId#HEADER_NAME} 同名。 */
    public static final String REQUEST_ID_HEADER = TraceId.HEADER_NAME;

    private TraceIds() {
    }

    /** 读取网关透传的 traceId；缺失时返回空串，由信封留空（不补位、不生成）。 */
    public static String of(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(REQUEST_ID_HEADER));
    }
}
