package com.msz.gateway.perf;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.gateway.config.GatewayOpsProperties;
import com.msz.gateway.filter.TraceIdFilter;
import com.msz.gateway.ops.Networks;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

import java.net.InetAddress;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 压测数据只读接口（design D4 / 任务 5.1）：{@code GET /gateway/perf/runs}。
 *
 * <ul>
 *   <li>成功：HTTP 200，{@code {"runs":[...]}}（与 {@code /gateway/routes} 同形的裸业务体，
 *       本接口属运维口径，不挂业务鉴权链）。</li>
 *   <li>非内网来源：HTTP 404 + 3006，与 /gateway/health、/gateway/routes 一致，不暴露接口存在性。</li>
 *   <li>perf 数据源未启用或数据库不可用：HTTP 503 + 5003（网关暂不可用），仅影响本接口，
 *       其余业务路由不受影响（design D4 必须缓解的风险）。</li>
 * </ul>
 *
 * <p>数据库访问是阻塞 JDBC，放到 {@link Schedulers#boundedElastic()} 执行，避免占用 Netty 事件循环。</p>
 */
@RestController
public class GatewayPerfController {

    public static final String RUNS_PATH = "/gateway/perf/runs";

    private static final Logger log = LoggerFactory.getLogger(GatewayPerfController.class);

    private final Optional<PerfRunReadRepository> repository;
    private final List<String> allowedNetworks;

    @Autowired
    public GatewayPerfController(GatewayOpsProperties opsProperties,
                                 Optional<PerfRunReadRepository> repository,
                                 @Value("${gateway.perf.enabled:true}") boolean perfEnabled) {
        this(opsProperties.allowedNetworksOrDefault(), repository, perfEnabled);
    }

    /** 单测便捷构造（可显式注入网段）。 */
    public GatewayPerfController(List<String> allowedNetworks,
                                 Optional<PerfRunReadRepository> repository,
                                 boolean perfEnabled) {
        this.allowedNetworks = allowedNetworks != null
                ? List.copyOf(allowedNetworks)
                : Networks.defaultAllowedNetworks();
        this.repository = perfEnabled ? repository : Optional.empty();
    }

    @GetMapping(RUNS_PATH)
    public Mono<ResponseEntity<Object>> runs(ServerWebExchange exchange) {
        if (!callerAllowed(exchange)) {
            return Mono.just(ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body((Object) ErrorResponse.of(ErrorCode.OBJECT_NOT_FOUND,
                            TraceIdFilter.resolve(exchange))));
        }
        if (repository.isEmpty()) {
            log.warn("perf 只读接口不可用：数据源未启用或未装配，返回 503");
            return Mono.just(unavailable(exchange));
        }
        return Mono.fromCallable(() -> repository.get().listRuns())
                .subscribeOn(Schedulers.boundedElastic())
                .map(this::ok)
                .onErrorResume(DataAccessException.class, e -> {
                    log.error("perf 只读查询失败，返回 503：{}", e.getMessage());
                    return Mono.just(unavailable(exchange));
                });
    }

    private boolean callerAllowed(ServerWebExchange exchange) {
        InetAddress remote = exchange.getRequest().getRemoteAddress() == null
                ? null : exchange.getRequest().getRemoteAddress().getAddress();
        String ip = remote == null ? "" : remote.getHostAddress();
        if (ip.isEmpty()) {
            // 真实 HTTP 场景由传输层填充；缺失（如内嵌/单测）视为不可判定，交由网络层保证
            return true;
        }
        boolean allowed = Networks.allowed(allowedNetworks, ip);
        if (!allowed) {
            log.warn("perf 接口拒绝非内网来源访问 ip={} path={}", ip, exchange.getRequest().getPath().value());
        }
        return allowed;
    }

    private ResponseEntity<Object> ok(List<PerfRunView> runs) {
        return ResponseEntity.ok((Object) Map.of("runs", runs));
    }

    private ResponseEntity<Object> unavailable(ServerWebExchange exchange) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body((Object) ErrorResponse.of(ErrorCode.GATEWAY_UNAVAILABLE,
                        TraceIdFilter.resolve(exchange)));
    }
}
