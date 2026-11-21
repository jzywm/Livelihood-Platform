package com.msz.gateway.ops;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.gateway.config.GatewayProperties;
import com.msz.gateway.filter.TraceIdFilter;
import com.msz.gateway.redis.GatewayRedisOps;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.handler.predicate.PredicateDefinition;
import org.springframework.cloud.gateway.route.RouteDefinition;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 运维接口(F7/8.1/8.2):健康检查与路由状态查询(无业务数据)。
 *
 * <ul>
 *   <li>{@code GET /gateway/health}:status / redis / version / instanceId;Redis 不可用或依赖
 *       DOWN 时返回 HTTP 503(供 LB 摘除实例)。</li>
 *   <li>两个运维接口对非内网来源统一返回 <b>404 + 3006</b>,响应体为 {@code _common} 的 Envelope
 *       (不暴露接口存在性,与 openapi 散文「非内网来源统一返回 404」一致)。</li>
 *   <li>{@code GET /gateway/routes}:当前路由表摘要(id/order/uri 脱敏/predicates/timeout/weight/ready),
 *       URI 中的账号口令(若有)一律脱敏,不输出内网明文凭据;{@code ready} 供调用方识别骨架服务
 *       (spec:骨架服务 MUST 标注未就绪),metadata 未声明时按已就绪处理以保持向后兼容。</li>
 * </ul>
 */
@RestController
public class GatewayOpsController {

    public static final String HEALTH_PATH = "/gateway/health";
    public static final String ROUTES_PATH = "/gateway/routes";

    private static final Duration PING_TIMEOUT = Duration.ofMillis(500);

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(GatewayOpsController.class);

    private final GatewayProperties properties;
    private final Optional<GatewayRedisOps> redis;
    private final RouteDefinitionLocator routeDefinitionLocator;
    private final String version;
    private final String instanceId;
    private final List<String> allowedNetworks;

    /** Spring 装配:allowedNetworks 来自 `gateway.ops.allowed-networks`(审查 I8)。 */
    @org.springframework.beans.factory.annotation.Autowired
    public GatewayOpsController(GatewayProperties properties,
                                com.msz.gateway.config.GatewayOpsProperties opsProperties,
                                Optional<GatewayRedisOps> redis,
                                RouteDefinitionLocator routeDefinitionLocator,
                                @Value("${gateway.version:dev}") String version,
                                @Value("${gateway.instance-id:local}") String instanceId) {
        this(properties, redis, routeDefinitionLocator, version, instanceId,
                opsProperties.allowedNetworksOrDefault());
    }

    /** 单测便捷构造:allowedNetworks == null 时取默认内网网段。 */
    public GatewayOpsController(GatewayProperties properties,
                                Optional<GatewayRedisOps> redis,
                                RouteDefinitionLocator routeDefinitionLocator,
                                String version,
                                String instanceId,
                                List<String> allowedNetworks) {
        this.properties = properties;
        this.redis = redis;
        this.routeDefinitionLocator = routeDefinitionLocator;
        this.version = version;
        this.instanceId = instanceId;
        this.allowedNetworks = allowedNetworks != null
                ? List.copyOf(allowedNetworks)
                : com.msz.gateway.ops.Networks.defaultAllowedNetworks();
    }

    /** 来源不在允许网段 → 404(不暴露运维接口存在性)。 */
    private boolean callerAllowed(ServerWebExchange exchange) {
        InetAddress remote = exchange.getRequest().getRemoteAddress() == null
                ? null : exchange.getRequest().getRemoteAddress().getAddress();
        String ip = remote == null ? "" : remote.getHostAddress();
        if (ip.isEmpty()) {
            // 传输层地址由服务器填充,真实 HTTP 场景不会缺失;缺失(如内嵌/单测)视为不可判定,交由网络层保证
            return true;
        }
        boolean allowed = Networks.allowed(allowedNetworks, ip);
        if (!allowed) {
            log.warn("运维接口拒绝非内网来源访问 ip={} path={}", ip, exchange.getRequest().getPath().value());
        }
        return allowed;
    }

    @GetMapping(HEALTH_PATH)
    public Mono<ResponseEntity<Object>> health(ServerWebExchange exchange) {
        if (!callerAllowed(exchange)) {
            // 非内网来源:404 + 3006 Envelope(不暴露运维接口存在性;错误响应统一走 _common Envelope)
            return Mono.just(notFound(exchange));
        }
        if (properties.store() == GatewayProperties.Store.MEMORY || redis.isEmpty()) {
            return Mono.just(ResponseEntity.ok((Object) body("UP", "memory")));
        }
        return redis.get().ping()
                .timeout(PING_TIMEOUT)
                .map(pong -> ResponseEntity.ok((Object) body("UP", "up")))
                .onErrorResume(e -> Mono.just(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                        .body((Object) body("DOWN", "down"))));
    }

    @GetMapping(ROUTES_PATH)
    public Mono<ResponseEntity<Object>> routes(ServerWebExchange exchange) {
        if (!callerAllowed(exchange)) {
            // 与 health 同口径:非内网来源 404 + 3006 Envelope(契约散文「非内网来源统一返回 404」)
            return Mono.just(notFound(exchange));
        }
        return routeDefinitionLocator.getRouteDefinitions()
                .map(this::summarize)
                .collectList()
                .map(list -> ResponseEntity.ok((Object) Map.of("routes", list)));
    }

    /** 运维接口非内网来源:404 + 3006,响应体为 _common Envelope(不暴露接口存在性)。 */
    private ResponseEntity<Object> notFound(ServerWebExchange exchange) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body((Object) ErrorResponse.of(ErrorCode.OBJECT_NOT_FOUND, TraceIdFilter.resolve(exchange)));
    }

    private Map<String, Object> body(String status, String redisState) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", status);
        body.put("redis", redisState);
        body.put("version", version);
        body.put("instanceId", instanceId);
        return body;
    }

    private Map<String, Object> summarize(RouteDefinition definition) {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("id", definition.getId());
        summary.put("order", definition.getOrder());
        summary.put("uri", sanitize(definition.getUri()));
        List<PredicateDefinition> predicates = definition.getPredicates();
        if (predicates != null && !predicates.isEmpty()) {
            summary.put("predicates", predicates.stream().map(this::describe).toList());
        }
        Map<String, Object> metadata = definition.getMetadata();
        // 就绪标记(任务 2.6):配置里未声明 ready 的既有路由按已就绪处理,保持向后兼容
        summary.put("ready", readyOf(metadata));
        if (metadata != null) {
            if (metadata.get("timeout") != null) {
                summary.put("timeout", metadata.get("timeout"));
            }
            if (metadata.get("weight") != null) {
                summary.put("weight", metadata.get("weight"));
            }
        }
        return summary;
    }

    /**
     * 解析路由就绪标记(任务 2.6):metadata 未声明 {@code ready} 时视为已就绪(向后兼容);
     * 显式布尔或字符串(配置绑定可能给 {@code Boolean} 或 {@code String})都按布尔语义解读。
     */
    private boolean readyOf(Map<String, Object> metadata) {
        Object value = metadata == null ? null : metadata.get("ready");
        if (value == null) {
            return true;
        }
        if (value instanceof Boolean flag) {
            return flag;
        }
        return !"false".equalsIgnoreCase(String.valueOf(value).trim());
    }

    /** 谓词摘要:单参数渲染为快捷式 {@code Path=/api/v1/acc/**},多参数渲染为 name + 参数表。 */
    private String describe(PredicateDefinition definition) {
        Map<String, String> args = definition.getArgs();
        if (args == null || args.isEmpty()) {
            return definition.getName();
        }
        if (args.size() == 1) {
            return definition.getName() + "=" + args.values().iterator().next();
        }
        return definition.getName() + args;
    }

    /** URI 脱敏:剥离 userInfo(账号口令),仅保留 scheme/host/port/path。 */
    private String sanitize(URI uri) {
        if (uri == null) {
            return null;
        }
        if (uri.getUserInfo() == null) {
            return uri.toString();
        }
        try {
            return new URI(uri.getScheme(), null, uri.getHost(), uri.getPort(),
                    uri.getPath(), uri.getQuery(), uri.getFragment()).toString();
        } catch (URISyntaxException e) {
            return uri.getScheme() + "://" + uri.getHost();
        }
    }
}
