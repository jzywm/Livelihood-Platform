package com.msz.gateway.error;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.gateway.filter.TraceIdFilter;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.nio.charset.StandardCharsets;

/**
 * 统一 Envelope 错误响应写出器(F5/D10 / tasks 5.2)。
 *
 * <p>reactive 侧只保留「写出」职责(响应状态、Content-Type、DataBuffer);响应体一律由
 * {@link ErrorResponse}(_common/web)构造——共享构造、不共享 handler 类(design D6)。</p>
 *
 * <p>过滤器对「客户端错误」(401/404/429)直接短路写出响应而非抛异常——原因:网关级熔断
 * (CircuitBreaker 过滤器)会把链上任何异常视为下游失败并转入 fallback,把 4xx 误报为 5xx 降级。
 * 直接写响应既能保证错误码语义正确,也不会污染熔断统计。真正的基础设施失败(超时/连接失败/
 * 依赖不可用)仍以异常抛出,由 {@link GatewayErrorWebExceptionHandler} 或熔断 fallback 处理。</p>
 */
public final class EnvelopeResponses {

    private final ObjectMapper mapper;

    public EnvelopeResponses(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    /** 写出 Envelope 失败响应(status + 平台错误码);响应已提交时降级为异常。 */
    public Mono<Void> write(ServerWebExchange exchange, HttpStatusCode status, int code) {
        ServerHttpResponse response = exchange.getResponse();
        if (response.isCommitted()) {
            return Mono.error(new IllegalStateException("响应已提交,无法写出错误响应"));
        }
        response.setStatusCode(status);
        response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
        byte[] body = serialize(ErrorResponse.of(code, TraceIdFilter.resolve(exchange)));
        DataBuffer buffer = response.bufferFactory().wrap(body);
        return response.writeWith(Mono.just(buffer));
    }

    private byte[] serialize(Envelope<?> envelope) {
        try {
            return mapper.writeValueAsBytes(envelope);
        } catch (JsonProcessingException e) {
            // 序列化兜底(几乎不可达):保留原 5000「内部错误」语义,构造与序列化都走公共实现,
            // 不再另写一份硬编码 JSON 结构(tasks 5.2)
            return ErrorResponse.toJson(ErrorResponse.of(ErrorCode.INTERNAL_ERROR, envelope.traceId()))
                    .getBytes(StandardCharsets.UTF_8);
        }
    }
}
