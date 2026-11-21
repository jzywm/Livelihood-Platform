package com.msz.gateway.filter;

import com.msz.common.web.TraceId;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.http.server.reactive.ServerHttpResponseDecorator;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.util.UUID;

/**
 * traceId 注入(F5 / tasks 5.3):读取口径委托 {@link TraceId#read}(_common/web,与 acc 同口径),
 * 生成职责唯一归网关(design D5)——缺失或不合法时 UUID 兜底;注入请求并回写响应头,保证全链路日志串链。
 *
 * <p>order = -10:鉴权链最前端,任何后续 Filter/路由抛错时错误响应也携带同一 traceId。</p>
 */
public final class TraceIdFilter implements GlobalFilter, Ordered {

    /** 与公共读取口径同源({@link TraceId#HEADER_NAME})。 */
    public static final String TRACE_ID_HEADER = TraceId.HEADER_NAME;
    public static final int ORDER = -10;

    /**
     * 网关唯一的 traceId 读取 + 生成口径:错误响应写出器与熔断 fallback 均委托本方法,
     * 不再各自持有读取实现(tasks 5.3)。
     *
     * <p>符合公共口径的既有标识原样沿用;缺失或不合法时生成 UUID——网关是唯一生成点(design D5)。</p>
     */
    public static String resolve(ServerWebExchange exchange) {
        String existing = TraceId.read(exchange.getRequest().getHeaders().getFirst(TRACE_ID_HEADER));
        return existing.isEmpty() ? UUID.randomUUID().toString() : existing;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        // 只采纳格式合法的客户端 traceId(审查 I14:避免日志/链路投毒),其余 UUID 兜底
        String finalTraceId = resolve(exchange);

        ServerHttpRequest mutatedRequest = exchange.getRequest().mutate()
                .header(TRACE_ID_HEADER, finalTraceId)
                .build();
        ServerHttpResponseDecorator decoratedResponse = new ServerHttpResponseDecorator(exchange.getResponse()) {
            @Override
            public Mono<Void> writeWith(org.reactivestreams.Publisher<? extends DataBuffer> body) {
                if (getHeaders().getFirst(TRACE_ID_HEADER) == null) {
                    getHeaders().add(TRACE_ID_HEADER, finalTraceId);
                }
                return super.writeWith(body);
            }

            @Override
            public Mono<Void> writeAndFlushWith(
                    org.reactivestreams.Publisher<? extends org.reactivestreams.Publisher<? extends DataBuffer>> body) {
                if (getHeaders().getFirst(TRACE_ID_HEADER) == null) {
                    getHeaders().add(TRACE_ID_HEADER, finalTraceId);
                }
                return super.writeAndFlushWith(body);
            }
        };

        ServerWebExchange traced = exchange.mutate()
                .request(mutatedRequest)
                .response(decoratedResponse)
                .build();
        // 链最前端落盘原始入口路径(路由 RewritePath 之后仍可读取,见 RequestPaths)
        RequestPaths.preserve(traced);
        return chain.filter(traced);
    }

    @Override
    public int getOrder() {
        return ORDER;
    }
}
