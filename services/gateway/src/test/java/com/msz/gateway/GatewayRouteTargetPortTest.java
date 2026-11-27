package com.msz.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.yaml.snakeyaml.Yaml;

import java.io.InputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * platform-gateway /「路由目标与端口登记一致」的「路由目标指向网关自身被禁止」场景:
 * 解析真实的 application.yml,断言**没有任何一条路由的缺省目标端口**等于网关自身的 server.port。
 *
 * <p>这里刻意不启动 Spring 上下文:集成测试里的路由 uri 已被 GATEWAY_*_URI 覆盖为 WireMock 端口,
 * 覆盖不到「上线用的缺省值」;只有直接读配置文件,才能挡住「cred 路由又指回 8081」这类自环回归。</p>
 */
class GatewayRouteTargetPortTest {

    /** 形如 ${GATEWAY_CRED_URI:http://localhost:8085} 的占位符,取冒号后的缺省值。 */
    private static final Pattern PLACEHOLDER_WITH_DEFAULT = Pattern.compile("\\$\\{[^:}]+:([^}]*)}");

    @Test
    @SuppressWarnings("unchecked")
    void noRouteTargetsGatewayOwnPort() throws Exception {
        Map<String, Object> root = loadApplicationYaml();

        Map<String, Object> server = (Map<String, Object>) root.get("server");
        assertThat(server).as("application.yml 必须声明 server.port").isNotNull();
        int gatewayPort = ((Number) server.get("port")).intValue();

        List<Map<String, Object>> routes = (List<Map<String, Object>>) descend(root,
                "spring", "cloud", "gateway", "server", "webflux", "routes");
        assertThat(routes).as("application.yml 必须声明路由清单").isNotNull().hasSize(8);

        List<String> violations = selfLoopingRoutes(routes, gatewayPort);

        // 失败信息必须打印冲突的路由 id 与端口,便于直接定位是哪条路由自环
        assertThat(violations)
                .as("路由缺省目标不得指向网关自身端口 %d;冲突路由:%s", gatewayPort, violations)
                .isEmpty();
    }

    /**
     * 反例自检(spec 场景里的例子:网关 8081 而 cred 路由被写成 8081):
     * 证明上面的断言不是空转——只要有一条路由指向网关自身端口,就必须被识别出来。
     */
    @Test
    void flagsRouteTargetingGatewayOwnPort() {
        List<Map<String, Object>> counterExample = List.of(
                Map.of("id", "acc", "uri", "${GATEWAY_ACC_URI:http://localhost:8080}"),
                Map.of("id", "cred", "uri", "${GATEWAY_CRED_URI:http://localhost:8081}"));

        List<String> violations = selfLoopingRoutes(counterExample, 8081);

        assertThat(violations).hasSize(1);
        assertThat(violations.get(0)).contains("cred").contains("8081");
    }

    /** 返回所有「目标端口 == 网关端口」的路由描述;为空表示无自环。 */
    private List<String> selfLoopingRoutes(List<Map<String, Object>> routes, int gatewayPort) {
        List<String> violations = new ArrayList<>();
        for (Map<String, Object> route : routes) {
            Object id = route.get("id");
            Object uri = route.get("uri");
            assertThat(id).as("每条路由必须有 id:%s", route).isNotNull();
            assertThat(uri).as("路由 %s 必须有 uri", id).isNotNull();

            String target = defaultTarget(String.valueOf(uri));
            int port = portOf(target, String.valueOf(id));
            if (port == gatewayPort) {
                violations.add(id + " -> " + target + " (端口 " + port + ")");
            }
        }
        return violations;
    }

    /** 取出占位符的缺省值(无占位符时原样返回),即环境变量未覆盖时的真实路由目标。 */
    private String defaultTarget(String uri) {
        if (!uri.startsWith("${")) {
            return uri;
        }
        Matcher matcher = PLACEHOLDER_WITH_DEFAULT.matcher(uri);
        assertThat(matcher.matches())
                .as("路由 uri 占位符必须带缺省值,否则无法校验自环:%s", uri)
                .isTrue();
        return matcher.group(1);
    }

    private int portOf(String target, String routeId) {
        URI uri = URI.create(target);
        if (uri.getPort() != -1) {
            return uri.getPort();
        }
        assertThat(uri.getScheme())
                .as("路由 %s 的缺省目标缺少可判定的端口:%s", routeId, target)
                .isIn("http", "https");
        return "https".equals(uri.getScheme()) ? 443 : 80;
    }

    /** 按点分键路径下钻;中间节点必须是对象(最后一级可能是列表,由调用方自行断言)。 */
    @SuppressWarnings("unchecked")
    private Object descend(Map<String, Object> root, String... path) {
        Object current = root;
        for (String key : path) {
            assertThat(current).as("application.yml 缺少键路径 %s", String.join(".", path))
                    .isInstanceOf(Map.class);
            Object next = ((Map<String, Object>) current).get(key);
            assertThat(next).as("application.yml 缺少键路径 %s", String.join(".", path)).isNotNull();
            current = next;
        }
        return current;
    }

    private Map<String, Object> loadApplicationYaml() throws Exception {
        ClassPathResource resource = new ClassPathResource("application.yml");
        assertThat(resource.exists()).as("application.yml 必须在测试类路径上").isTrue();
        try (InputStream in = resource.getInputStream()) {
            return new Yaml().load(in);
        }
    }
}