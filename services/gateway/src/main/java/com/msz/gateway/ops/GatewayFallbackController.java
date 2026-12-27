package com.msz.gateway.ops;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.gateway.error.GatewayErrorWebExceptionHandler;
import com.msz.gateway.filter.TraceIdFilter;
import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * 熔断降级端点(F4):Spring Cloud Gateway CircuitBreaker 过滤器经
 * {@code fallbackUri: forward:/gateway-fallback} 指向本端点。
 *
 * <p><b>本端点收到的是「熔断过滤器捕获到的下游异常」,必须按失败形态分流</b>——不能一律当作
 * 熔断降级:熔断打开 / 无可用实例属「快速失败」(503),等待下游属「通道慢」(504),
 * 两者共用业务码 5002(design D1)。</p>
 * <ul>
 *   <li>下游等待超时({@code TimeoutException}:{@code TimeoutFilter} 在熔断器作用域内抛出的超时、
 *       或 CircuitBreaker 自身 TimeLimiter 的超时)→ <b>504 + 5002</b>,且不带降级标记头:
 *       它是「通道慢」,不是「熔断降级」;</li>
 *   <li>其余(熔断打开 {@code CallNotPermittedException} / 无可用实例 / 连接失败)→
 *       <b>503 + 5002</b>,带 {@link #FALLBACK_HEADER} 标记头,便于运维识别降级。</li>
 * </ul>
 *
 * <p>超时判据与错误处理器共用 {@link GatewayErrorWebExceptionHandler#isTimeout},避免
 * 「异常直接冒泡走错误处理器」「异常先被 fallback 捕获」两条链路给出不同状态码。</p>
 *
 * <p>响应体统一由 {@link ErrorResponse}(_common/web)构造(tasks 5.2):本类只保留 reactive 侧
 * 端点职责,不共用 acc 的 handler 类;traceId 取自网关唯一读取口径 {@link TraceIdFilter#resolve}。</p>
 */
@RestController
public class GatewayFallbackController {

    public static final String FALLBACK_HEADER = "X-Gateway-Fallback";
    public static final String PATH = "/gateway-fallback";

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(GatewayFallbackController.class);

    /**
     * 与请求方法无关:CircuitBreaker 的 {@code fallbackUri} 是 forward,会保留原始请求方法。
     * 若这里只映射 GET,POST/PUT/DELETE 的 fallback 会被 WebFlux 判为 405(再被错误处理器包装成
     * 405+5000),超时与熔断语义都会被伪装成「方法不允许」。因此显式映射各业务方法,是否降级仍只由
     * cause 决定。
     */
    @RequestMapping(value = PATH, method = {
            RequestMethod.GET,
            RequestMethod.POST,
            RequestMethod.PUT,
            RequestMethod.DELETE,
            RequestMethod.PATCH
    })
    public Mono<ResponseEntity<Envelope<Object>>> fallback(ServerWebExchange exchange) {
        // 仅接受网关内部的熔断 forward:外部直接访问该路径不得伪造"降级/超时"响应(审查 Minor)
        Throwable cause = circuitBreakerCause(exchange);
        if (cause == null) {
            return Mono.just(ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(ErrorResponse.of(ErrorCode.OBJECT_NOT_FOUND, TraceIdFilter.resolve(exchange))));
        }
        // 超时与熔断 fallback 同样走公共构造(A4/R2):不允许绕过 ErrorResponse 直接用 Envelope.fail
        Envelope<Object> body = ErrorResponse.of(ErrorCode.DEPENDENCY_TIMEOUT, TraceIdFilter.resolve(exchange));
        if (GatewayErrorWebExceptionHandler.isTimeout(cause)) {
            // 超时不是降级:504 + 5002,且不打降级标记头,运维据此与「熔断打开」区分
            log.warn("网关路由超时:等待下游超过路由超时,返回 504/5002");
            return Mono.just(ResponseEntity.status(HttpStatus.GATEWAY_TIMEOUT).body(body));
        }
        log.warn("网关级熔断降级:快速失败 503/5002(下游连续失败)");
        return Mono.just(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(FALLBACK_HEADER, "true")
                .body(body));
    }

    /**
     * 取熔断过滤器写入的原始异常;null 表示这不是网关内部 forward。SCG 的 CircuitBreaker 过滤器
     * 触发 fallback 时会把捕获到的异常写入 {@code CIRCUITBREAKER_EXECUTION_EXCEPTION_ATTR}
     * (回退目标 URI 在转发过程中已被改写,不能作为判据)。
     */
    private Throwable circuitBreakerCause(ServerWebExchange exchange) {
        Object cause = exchange.getAttribute(ServerWebExchangeUtils.CIRCUITBREAKER_EXECUTION_EXCEPTION_ATTR);
        return cause instanceof Throwable throwable ? throwable : null;
    }
}
