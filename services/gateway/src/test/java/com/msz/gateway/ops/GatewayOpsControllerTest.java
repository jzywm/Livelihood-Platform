package com.msz.gateway.ops;

import com.msz.gateway.config.GatewayProperties;
import com.msz.gateway.redis.GatewayRedisOps;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.gateway.route.RouteDefinition;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.web.reactive.server.WebTestClient;
import org.yaml.snakeyaml.Yaml;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.io.InputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 任务 8.1/8.2 验证:运维接口——health(status/redis/version/instanceId,DOWN 时 503)
 * 与 routes(id/order/uri 脱敏/predicates/timeout/weight/ready 摘要);
 * 任务 2.6 / 9.1:骨架服务 delivery 已随 implement-delivery-realtime 翻为 ready=true;trade 已接入并翻为 true,
 * 其余已实现服务 ready=true。
 */
class GatewayOpsControllerTest {

    private GatewayProperties props(GatewayProperties.Store store) {
        return new GatewayProperties(
                GatewayProperties.Auth.of(List.of(), ""),
                GatewayProperties.RateLimit.defaults(),
                store,
                List.of(),
                List.of());
    }

    private RouteDefinitionLocator locator(RouteDefinition... definitions) {
        return () -> Flux.fromArray(definitions);
    }

    private RouteDefinition accRoute() {
        RouteDefinition definition = new RouteDefinition();
        definition.setId("acc");
        definition.setUri(URI.create("http://user:secret@acc:8080"));
        definition.setOrder(1);
        definition.setPredicates(List.of(
                new org.springframework.cloud.gateway.handler.predicate.PredicateDefinition("Path=/api/v1/acc/**")));
        definition.setMetadata(Map.of("timeout", 1000, "weight", 100));
        return definition;
    }

    private WebTestClient client(GatewayProperties properties, Optional<GatewayRedisOps> redis,
                                 RouteDefinitionLocator locator) {
        GatewayOpsController controller = new GatewayOpsController(
                properties, redis, locator, "0.1.0-SNAPSHOT", "inst-test", null);
        return WebTestClient.bindToController(controller).build();
    }

    @Test
    void healthIsUpInMemoryStore() {
        client(props(GatewayProperties.Store.MEMORY), Optional.empty(), locator())
                .get().uri("/gateway/health")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("UP")
                .jsonPath("$.redis").isEqualTo("memory")
                .jsonPath("$.version").isEqualTo("0.1.0-SNAPSHOT")
                .jsonPath("$.instanceId").isEqualTo("inst-test");
    }

    @Test
    void healthIsUpWhenRedisResponds() {
        GatewayRedisOps redis = mock(GatewayRedisOps.class);
        when(redis.ping()).thenReturn(Mono.just("PONG"));

        client(props(GatewayProperties.Store.REDIS), Optional.of(redis), locator())
                .get().uri("/gateway/health")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("UP")
                .jsonPath("$.redis").isEqualTo("up");
    }

    @Test
    void healthIsDownWith503WhenRedisUnreachable() {
        GatewayRedisOps redis = mock(GatewayRedisOps.class);
        when(redis.ping()).thenReturn(Mono.error(new RuntimeException("connection refused")));

        client(props(GatewayProperties.Store.REDIS), Optional.of(redis), locator())
                .get().uri("/gateway/health")
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectBody()
                .jsonPath("$.status").isEqualTo("DOWN")
                .jsonPath("$.redis").isEqualTo("down");
    }

    @Test
    void routesReturnsSanitizedSummary() {
        client(props(GatewayProperties.Store.MEMORY), Optional.empty(), locator(accRoute()))
                .get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.routes[0].id").isEqualTo("acc")
                .jsonPath("$.routes[0].order").isEqualTo(1)
                .jsonPath("$.routes[0].predicates[0]").isEqualTo("Path=/api/v1/acc/**")
                .jsonPath("$.routes[0].timeout").isEqualTo(1000)
                .jsonPath("$.routes[0].weight").isEqualTo(100)
                // metadata 未声明 ready → 按已就绪处理(向后兼容)
                .jsonPath("$.routes[0].ready").isEqualTo(true)
                // 凭据脱敏:不得出现明文账号口令
                .jsonPath("$.routes[0].uri").value(uri -> {
                    String value = String.valueOf(uri);
                    org.assertj.core.api.Assertions.assertThat(value)
                            .doesNotContain("secret")
                            .doesNotContain("user");
                });
    }

    @Test
    void routesToleratesMissingMetadata() {
        RouteDefinition definition = new RouteDefinition();
        definition.setId("plain");
        definition.setUri(URI.create("http://acc:8080"));

        client(props(GatewayProperties.Store.MEMORY), Optional.empty(), locator(definition))
                .get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.routes[0].id").isEqualTo("plain")
                .jsonPath("$.routes[0].uri").isEqualTo("http://acc:8080")
                .jsonPath("$.routes[0].timeout").doesNotExist()
                .jsonPath("$.routes[0].weight").doesNotExist()
                .jsonPath("$.routes[0].ready").isEqualTo(true);
    }

    /** metadata 显式 ready=false(骨架服务)→ 视图 ready=false;字符串写法同样按布尔语义解读。 */
    @Test
    void routesExposeExplicitNotReadyFlag() {
        RouteDefinition skeleton = new RouteDefinition();
        skeleton.setId("prod");
        skeleton.setUri(URI.create("http://localhost:8086"));
        skeleton.setMetadata(Map.of("timeout", 1000, "weight", 100, "ready", false));

        RouteDefinition stringFlag = new RouteDefinition();
        stringFlag.setId("legacy-skeleton");
        stringFlag.setUri(URI.create("http://localhost:8099"));
        stringFlag.setMetadata(Map.of("ready", "false"));

        client(props(GatewayProperties.Store.MEMORY), Optional.empty(), locator(skeleton, stringFlag))
                .get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.routes[0].ready").isEqualTo(false)
                .jsonPath("$.routes[1].ready").isEqualTo(false);
    }

    /**
     * 任务 2.6 / 9.1 验收:解析真实的 application.yml,8 条路由经 /gateway/routes 暴露 ready 标记——
     * 已实现服务 acc/cred/assist/aicore/delivery/profile/prod/trade 全部为 true
     * (PROD 由 implement-prod-service 任务 12.4 翻为 true;TRADE 由任务 9.3 翻为 true;
     * DELIVERY 由 implement-delivery-realtime 任务 9.1 翻为 true)。
     */
    @Test
    void configuredRoutesExposeReadyFlag() throws Exception {
        List<RouteDefinition> definitions = configuredRoutes();
        assertThat(definitions).as("application.yml 路由清单应为 8 条").hasSize(8);

        @SuppressWarnings("unchecked")
        Map<String, Object> body = client(props(GatewayProperties.Store.MEMORY), Optional.empty(),
                locator(definitions.toArray(new RouteDefinition[0])))
                .get().uri("/gateway/routes")
                .exchange()
                .expectStatus().isOk()
                .expectBody(Map.class)
                .returnResult().getResponseBody();
        assertThat(body).isNotNull();

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> routes = (List<Map<String, Object>>) body.get("routes");
        Map<String, Object> readyById = new LinkedHashMap<>();
        for (Map<String, Object> route : routes) {
            assertThat(route.get("ready")).as("路由 %s 必须暴露 ready 字段", route.get("id")).isNotNull();
            readyById.put(String.valueOf(route.get("id")), route.get("ready"));
        }

        assertThat(readyById).as("已实现服务必须标注就绪")
                // 任务 9.1:DELIVERY 业务接口随 implement-delivery-realtime 落地 → ready=true
                .containsEntry("delivery", true)
                // 任务 9.3:trade 已完成脚手架并可启动,业务接口随本变更落地 → ready=true
                .containsEntry("trade", true)
                .containsEntry("acc", true)
                .containsEntry("cred", true)
                .containsEntry("assist", true)
                .containsEntry("aicore", true)
                .containsEntry("profile", true)
                .containsEntry("prod", true);
    }

    /** 从真实 application.yml 构造路由定义(只取 id/uri/metadata,足以走 /gateway/routes 摘要)。 */
    @SuppressWarnings("unchecked")
    private List<RouteDefinition> configuredRoutes() throws Exception {
        ClassPathResource resource = new ClassPathResource("application.yml");
        assertThat(resource.exists()).as("application.yml 必须在测试类路径上").isTrue();
        Map<String, Object> root;
        try (InputStream in = resource.getInputStream()) {
            root = new Yaml().load(in);
        }

        Object node = root;
        for (String key : List.of("spring", "cloud", "gateway", "server", "webflux", "routes")) {
            assertThat(node).as("application.yml 缺少键路径 %s", key).isInstanceOf(Map.class);
            node = ((Map<String, Object>) node).get(key);
        }
        assertThat(node).as("application.yml 必须声明路由清单").isInstanceOf(List.class);

        List<RouteDefinition> definitions = new ArrayList<>();
        for (Map<String, Object> route : (List<Map<String, Object>>) node) {
            RouteDefinition definition = new RouteDefinition();
            definition.setId(String.valueOf(route.get("id")));
            // uri 形如 ${GATEWAY_ACC_URI:http://localhost:8080},不是合法 URI 字面量,取占位符缺省值
            definition.setUri(URI.create(defaultTarget(String.valueOf(route.get("uri")))));
            definition.setMetadata((Map<String, Object>) route.get("metadata"));
            definitions.add(definition);
        }
        return definitions;
    }

    private static final Pattern PLACEHOLDER_WITH_DEFAULT =
            Pattern.compile("\\$\\{[^:}]+:([^}]*)}");

    /** 无占位符时原样返回;有占位符时返回冒号后的缺省值(环境变量未覆盖时的路由目标)。 */
    private String defaultTarget(String uri) {
        if (!uri.startsWith("${")) {
            return uri;
        }
        Matcher matcher = PLACEHOLDER_WITH_DEFAULT.matcher(uri);
        assertThat(matcher.matches()).as("路由 uri 占位符必须带缺省值:%s", uri).isTrue();
        return matcher.group(1);
    }
}
