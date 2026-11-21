package com.msz.common.web;

import java.util.regex.Pattern;

/**
 * traceId 读取与透传约定（tasks 3.3 / design D5）。
 *
 * <p>生成职责唯一归网关（PDD「网关 traceId 注入/透传」，网关为唯一入口）；服务侧只做
 * 「读取 + 沿用」：请求头 {@value #HEADER_NAME} 存在且格式合法时原样沿用，缺失、空白或
 * 不合法时返回空串——不生成、不拒绝请求、不抛异常，信封 traceId 留空由调用方决定补位。</p>
 *
 * <p>纯 Java 约定：入参是调用方已取到的头值，本类不引用任何容器类型（spring-web /
 * webflux / servlet），servlet 侧与 reactive 侧共用同一口径。</p>
 */
public final class TraceId {

    /** 与 gateway TraceIdFilter.TRACE_ID_HEADER、openapi TraceIdHeader 同名。 */
    public static final String HEADER_NAME = "X-Request-Id";

    /** 缺失或不合法时的占位值：空串（绝不返回 null，调用方无需判空分支）。 */
    public static final String ABSENT = "";

    /** 合法 traceId：1~64 位字母/数字/点/下划线/连字符（与网关白名单同口径）。 */
    private static final Pattern PATTERN = Pattern.compile("[A-Za-z0-9._-]{1,64}");

    private TraceId() {
    }

    /**
     * 读取口径：已有合法值原样沿用；缺失/空白/不合法返回 {@link #ABSENT}。
     *
     * <p>不拒绝请求、不抛异常、不重新生成——下游服务 MUST NOT 覆盖已有标识，
     * 缺失时如何补位归网关。</p>
     */
    public static String read(String headerValue) {
        if (headerValue == null) {
            return ABSENT;
        }
        return PATTERN.matcher(headerValue).matches() ? headerValue : ABSENT;
    }

    /** 是否已存在可沿用的 traceId（{@link #read} 的非空判定）。 */
    public static boolean isPresent(String headerValue) {
        return !read(headerValue).isEmpty();
    }

    /**
     * 透传口径：向下游请求或响应头写入的值。
     *
     * <p>读取结果原样透传；返回 {@link #ABSENT} 表示「不写该头」（不伪造一个值，
     * 避免下游看到非法或重复生成的标识）。</p>
     */
    public static String propagate(String traceId) {
        return read(traceId);
    }
}
