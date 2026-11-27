package com.msz.prod.infrastructure.web;

import com.msz.common.web.TraceId;
import jakarta.servlet.http.HttpServletRequest;

/**
 * traceId 读取的 servlet 薄适配（design §2.1 / 变更设计 D14）：只把请求头 {@code X-Request-Id}
 * 取出并转交公共层 {@link TraceId#read(String)}。
 *
 * <p>三件被禁止的事——**不生成、不拒绝、不覆盖**：</p>
 * <ul>
 *   <li>合法（1~64 位 {@code [A-Za-z0-9._-]}）原样沿用；</li>
 *   <li>缺失 / 空白 / 不合法返回 {@link TraceId#ABSENT}（空串），信封据此留空；</li>
 *   <li>不抛异常、不改写头值：生成职责唯一归网关，服务侧自造会产生两个 id。</li>
 * </ul>
 *
 * <p><b>为何 controller 不调用本类</b>：07 号 G-04 禁止 {@code controller/} import
 * {@code com.msz.prod.infrastructure}，故 {@code controller/GlobalExceptionHandler} 直接调用
 * {@link TraceId#read(String)} 读同一个头名（{@link TraceId#HEADER_NAME}），两处共享同一口径、
 * 不存在第二套读取规则。本类只服务基础设施层（请求级 Filter、出向客户端透传）。</p>
 *
 * <p>向下游透传一律走 {@link TraceId#propagate(String)}：返回空串即「不写该头」，不伪造值。</p>
 */
public final class TraceIdSupport {

    /** 与网关、{@link TraceId#HEADER_NAME}、{@code openapi.yaml} 的 TraceIdHeader 同名。 */
    public static final String REQUEST_ID_HEADER = TraceId.HEADER_NAME;

    private TraceIdSupport() {
    }

    /** 读取网关透传的 traceId；缺失 / 非法返回空串（不生成、不拒绝请求）。 */
    public static String of(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(REQUEST_ID_HEADER));
    }

    /** 向下游透传：原样返回合法值，空串表示不写该头。 */
    public static String propagate(String traceId) {
        return TraceId.propagate(traceId);
    }
}