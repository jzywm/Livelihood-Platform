package com.msz.profile.controller.support;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;

/**
 * 控制器侧请求读取口径：traceId 只读不生成。
 *
 * <p>生成职责唯一归网关（{@code TraceId} 的约定）；本类只把请求头
 * {@value com.msz.common.web.TraceId#HEADER_NAME} 交给 {@link TraceId#read(String)}，
 * 缺失/空白/非法时返回空串，不拒绝请求、不伪造标识。</p>
 *
 * <p>落 {@code controller/support/} 的依据：纯请求头读取函数，无业务判断，
 * 07 号 G-03 的 {@code controller/} 根包例外位。</p>
 */
public final class ProfileRequests {

    private ProfileRequests() {
    }

    /** 读取并校验 traceId；缺失或非法时返回 {@link TraceId#ABSENT}（空串）。 */
    public static String traceId(HttpServletRequest request) {
        return request == null ? TraceId.ABSENT : TraceId.read(request.getHeader(TraceId.HEADER_NAME));
    }
}