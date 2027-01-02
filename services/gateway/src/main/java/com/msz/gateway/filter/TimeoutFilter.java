package com.msz.gateway.filter;

import com.msz.gateway.config.GatewayProperties;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.core.Ordered;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;

/**
 * 路由级超时(F4,order 100):读取路由 metadata.timeout(毫秒)对下游链路施加超时,
 * 缺省用 GatewayProperties.DEFAULT_TIMEOUT_MS(内部服务 1s 分级);
 * 超时 → TimeoutException → 504+5002。
 *
 * <p>该异常有两条出口,状态码口径必须一致(design D1):直接冒泡时由
 * {@code GatewayErrorWebExceptionHandler} 映射 504;若先被路由上的 CircuitBreaker 过滤器
 * 捕获(后者包在本过滤器外层,经 {@code fallbackUri} 转 forward),则由
 * {@code GatewayFallbackController} 按同一超时判据还原 504。熔断打开 / 无可用实例的快速失败
 * 仍为 503+5002,两类共用业务码 5002、靠 HTTP 状态码区分「通道慢」与「通道挂」。</p>
 */
public final class TimeoutFilter implements GlobalFilter, Ordered {

    public static final int ORDER = 100;
    public static final String METADATA_TIMEOUT = "timeout";

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TimeoutFilter.class);

    /** 规范化入口路径 → 覆盖超时毫秒数;此表仅由配置构造时写入,运行时只读。 */
    private final Map<String, Long> pathTimeouts;

    /** 无路径覆盖(兼容既有装配与单测)。 */
    public TimeoutFilter() {
        this(List.of());
    }

    /** 从网关配置读取 {@code gateway.path-timeouts}。 */
    public TimeoutFilter(GatewayProperties properties) {
        this(properties == null ? List.of() : properties.pathTimeouts());
    }

    /**
     * 构造路径超时覆盖表。
     *
     * <p>配置中的路径按与入口守卫相同的规则规范化;非法路径、非正超时条目只告警忽略,
     * 不影响其它覆盖项与路由 {@code metadata.timeout} 的默认行为。</p>
     */
    TimeoutFilter(List<GatewayProperties.PathTimeout> overrides) {
        Map<String, Long> resolved = new LinkedHashMap<>();
        if (overrides != null) {
            for (GatewayProperties.PathTimeout item : overrides) {
                if (item == null) {
                    continue;
                }
                String canonical = RequestPaths.canonicalize(item.path());
                if (canonical == null) {
                    log.warn("gateway.path-timeouts 路径非法({}),忽略该条覆盖", item.path());
                    continue;
                }
                if (item.timeoutMs() == null || item.timeoutMs() <= 0) {
                    log.warn("gateway.path-timeouts [{}] 超时非法({}),忽略该条覆盖",
                            canonical, item.timeoutMs());
                    continue;
                }
                if (resolved.put(canonical, item.timeoutMs()) != null) {
                    log.warn("gateway.path-timeouts 路径 [{}] 重复配置,采用后者 {}ms",
                            canonical, item.timeoutMs());
                }
            }
        }
        this.pathTimeouts = Map.copyOf(resolved);
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        long timeoutMillis = timeoutMillis(exchange);
        return chain.filter(exchange)
                .timeout(Duration.ofMillis(timeoutMillis),
                        Mono.error(new TimeoutException("路由超时 " + timeoutMillis + "ms")));
    }

    private long timeoutMillis(ServerWebExchange exchange) {
        String originalPath = RequestPaths.canonicalize(RequestPaths.of(exchange));
        Long override = originalPath == null ? null : pathTimeouts.get(originalPath);
        if (override != null) {
            // 路径覆盖优先于路由 metadata.timeout;仅精确命中配置的入口路径生效
            return override;
        }
        Route route = exchange.getAttribute(ServerWebExchangeUtils.GATEWAY_ROUTE_ATTR);
        if (route == null || route.getMetadata() == null) {
            return GatewayProperties.DEFAULT_TIMEOUT_MS;
        }
        Object value = route.getMetadata().get(METADATA_TIMEOUT);
        if (value == null) {
            return GatewayProperties.DEFAULT_TIMEOUT_MS;
        }
        long parsed = parseTimeout(value);
        if (parsed <= 0) {
            // 值域非法(非数字 / 0 / 负数)→ 回退默认,绝不因配置错误让某条路由全量立即超时或 500
            log.warn("路由 [{}] metadata.timeout 非法({}),回退默认 {}ms",
                    route.getId(), value, GatewayProperties.DEFAULT_TIMEOUT_MS);
            return GatewayProperties.DEFAULT_TIMEOUT_MS;
        }
        return parsed;
    }

    private long parseTimeout(Object value) {
        if (value instanceof Number number) {
            return number.longValue();
        }
        try {
            return Long.parseLong(String.valueOf(value).trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    @Override
    public int getOrder() {
        return ORDER;
    }
}
