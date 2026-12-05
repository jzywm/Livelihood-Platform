package com.msz.delivery.controller.support;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;

/**
 * 接入层请求工具（servlet 侧薄适配器）。
 *
 * <p>traceId 读取口径全部收敛到公共 {@link TraceId#read(String)}：请求头
 * {@code X-Request-Id} 合法则原样沿用，缺失/空白/不合法返回空串（{@link TraceId#ABSENT}）。
 * 服务侧<b>只读取、不生成</b>——生成职责唯一归网关，服务侧再生成会出现「谁先生效」的歧义。</p>
 */
public final class DeliveryRequests {

    /** 与网关、公共 {@link TraceId#HEADER_NAME} 同名。 */
    public static final String TRACE_ID_HEADER = TraceId.HEADER_NAME;

    private DeliveryRequests() {
    }

    /**
     * 读取网关透传的 traceId。
     *
     * @param request 当前请求，可为 {@code null}（无请求上下文时返回空串）
     * @return 合法 traceId；缺失/空白/不合法时为空串（交信封留空，不补位）
     */
    public static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TRACE_ID_HEADER));
    }
}