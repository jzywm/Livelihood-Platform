package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.infrastructure.web.InternalTokenFilter;
import java.lang.reflect.Constructor;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * 任务 6.3 的服务级断言：内部路径与前端路径在<b>路由表</b>上分离（不依赖网关）。
 *
 * <p><b>为什么扫描全部 {@code @RestController}</b>（G6 验收返修 N2）：原用例只登记了 3 个控制器，
 * 新增的 auth / audit / feeds / guidance / merchants / health 端点即使误落到内部前缀也测不出来。
 * 本类从 classpath 扫描 {@code com.msz.profile.controller} 下的<b>全部</b> {@code @RestController}
 * （排除测试用例里的嵌套探针类），逐个装配进 {@code MockMvc}，再断言：</p>
 * <ul>
 *   <li>扫描到的控制器集合与实际进入路由表的控制器集合<b>一致</b>（没有控制器被漏登记）；</li>
 *   <li>内部控制器（类名含 {@code Internal}）的<b>全部</b>映射都在 {@code /profile/internal/} 前缀下，
 *       且内部读的 GET 与 POST <b>同路径</b> {@code /profile/internal/profile}（ASSIST 的 {@code weights_path}
 *       缺省等于 {@code path}，design D4）；内部写的 {@code POST /profile/internal/events}（任务 2.2）
 *       也落在同一前缀下，只有 POST 一个方法；</li>
 *   <li>其余控制器（前端 / 健康检查）的映射<b>没有一条</b>落在 {@code /profile/internal/} 前缀下；</li>
 *   <li>{@link InternalTokenFilter#INTERNAL_PATH_PREFIX} 恰为 {@code /profile/internal/}：内部前缀
 *       同时是过滤器的守卫前缀，两者一致才能保证「内部端点一律要 Token、前端端点一律不要」。</li>
 * </ul>
 *
 * <p>这里从 {@code MockMvc} 的 {@code WebApplicationContext} 取真实的
 * {@code RequestMappingHandlerMapping}（standalone 模式下也装配了 Spring MVC 的默认映射组件），
 * 因此断言的是框架解析出的路由，而不是注解文本。</p>
 */
class ProfileRouteMappingTest {

    private static final String INTERNAL_PREFIX = InternalTokenFilter.INTERNAL_PATH_PREFIX;
    private static final String INTERNAL_PATH = "/profile/internal/profile";
    /** 内部写入口（任务 2.2：行为事件写入 + 日聚合，只有 POST）。 */
    private static final String INTERNAL_EVENTS_PATH = "/profile/internal/events";
    private static final String CONTROLLER_PACKAGE = "com.msz.profile.controller";

    private RequestMappingHandlerMapping handlerMapping;

    /** classpath 扫描到的全部顶层控制器类型（排序后便于稳定断言）。 */
    private Set<Class<?>> scannedControllers;

    @BeforeEach
    void setUp() throws Exception {
        scannedControllers = scanControllers();
        Object[] controllers = scannedControllers.stream()
                .map(ProfileRouteMappingTest::instantiate)
                .toArray();

        MockMvc mvc = MockMvcBuilders.standaloneSetup(controllers).build();
        WebApplicationContext context = mvc.getDispatcherServlet().getWebApplicationContext();
        assertThat(context).isNotNull();
        Map<String, RequestMappingHandlerMapping> mappings =
                context.getBeansOfType(RequestMappingHandlerMapping.class);
        assertThat(mappings).as("standalone MockMvc 必须装配 RequestMappingHandlerMapping").isNotEmpty();
        handlerMapping = mappings.values().iterator().next();
    }

    @Test
    @DisplayName("6.3 扫描到的全部 @RestController 都进入路由表（没有控制器漏登记）")
    void everyScannedControllerIsRegistered() {
        Set<Class<?>> registered = new TreeSet<>(
                (left, right) -> left.getName().compareTo(right.getName()));
        handlerMapping.getHandlerMethods().values()
                .forEach(handler -> registered.add(handler.getBeanType()));

        assertThat(registered).containsExactlyInAnyOrderElementsOf(scannedControllers);
        assertThat(scannedControllers).extracting(Class::getSimpleName)
                .as("至少覆盖四权 / 授权 / 审计 / 信息流 / 商铺画像 / 内部读 / 健康检查")
                .contains("ProfileMeController", "ProfileRightsController", "ProfileAuthController",
                        "ProfileAuditController", "ProfileFeedController", "ProfileMerchantController",
                        "InternalProfileController", "HealthController");
    }

    @Test
    @DisplayName("6.3 内部端点全部在 /profile/internal/ 下：GET + POST 同路径 /profile/internal/profile，POST /profile/internal/events")
    void internalEndpointsLiveUnderInternalPrefix() {
        Map<String, Set<RequestMethod>> routes = routesOf(InternalProfileController.class);

        assertThat(routes).containsOnlyKeys(INTERNAL_PATH, INTERNAL_EVENTS_PATH);
        assertThat(routes.get(INTERNAL_PATH))
                .as("GET 与 POST 必须同路径（ASSIST weights_path 缺省等于 path）")
                .containsExactlyInAnyOrder(RequestMethod.GET, RequestMethod.POST);
        assertThat(routes.get(INTERNAL_EVENTS_PATH))
                .as("行为事件写入只有 POST（任务 2.2：无前端上报接口）")
                .containsExactly(RequestMethod.POST);
        for (String path : routes.keySet()) {
            assertThat(path).startsWith(INTERNAL_PREFIX);
        }
        assertThat(INTERNAL_PREFIX).isEqualTo("/profile/internal/");
    }

    @Test
    @DisplayName("6.3 前端端点不在内部前缀下：除内部控制器外，全部映射都不得落入 /profile/internal/")
    void frontendEndpointsAreSeparatedFromInternalPrefix() {
        List<String> frontendPaths = new ArrayList<>();
        Set<String> internalPathSet = routesOf(InternalProfileController.class).keySet();
        for (Class<?> controller : scannedControllers) {
            if (controller == InternalProfileController.class) {
                continue;
            }
            frontendPaths.addAll(routesOf(controller).keySet());
        }

        // 具体端点仍要真的存在（防止「控制器被漏登记 → 空集合永远通过」）
        assertThat(frontendPaths).contains("/profile/me", "/profile/me/opt-out", "/profile/auth",
                "/profile/audit", "/profile/feeds", "/profile/guidance", "/health");
        assertThat(frontendPaths).allSatisfy(path -> assertThat(path)
                .as("前端 / 健康检查路径不得落入内部前缀").doesNotStartWith(INTERNAL_PREFIX));
        assertThat(frontendPaths).doesNotContainAnyElementsOf(internalPathSet);
    }

    @Test
    @DisplayName("6.3 过滤器守卫前缀与内部路由前缀一致，且不覆盖任何前端路由")
    void internalTokenPrefixMatchesInternalRoutesOnly() {
        Set<String> internalPaths = routesOf(InternalProfileController.class).keySet();
        Set<String> frontendPaths = new LinkedHashSet<>();
        for (Class<?> controller : scannedControllers) {
            if (controller != InternalProfileController.class) {
                frontendPaths.addAll(routesOf(controller).keySet());
            }
        }

        assertThat(internalPaths).allSatisfy(
                path -> assertThat(path).startsWith(InternalTokenFilter.INTERNAL_PATH_PREFIX));
        assertThat(frontendPaths).noneMatch(
                path -> path.startsWith(InternalTokenFilter.INTERNAL_PATH_PREFIX));
    }

    // ------------------------------------------------------------------ 夹具

    /**
     * classpath 扫描全部顶层 {@code @RestController}（跳过测试用例内的嵌套探针类，
     * 例如 {@code ProfileErrorContractTest$ProbeController}）。
     */
    private static Set<Class<?>> scanControllers() throws ClassNotFoundException {
        ClassPathScanningCandidateComponentProvider scanner =
                new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        Set<Class<?>> controllers = new TreeSet<>(
                (left, right) -> left.getName().compareTo(right.getName()));
        for (BeanDefinition definition : scanner.findCandidateComponents(CONTROLLER_PACKAGE)) {
            String className = definition.getBeanClassName();
            if (className == null || className.contains("$")) {
                continue;
            }
            controllers.add(Class.forName(className));
        }
        assertThat(controllers).as("必须扫描到控制器（扫描失效会让下面所有断言变成空集合自证）")
                .isNotEmpty();
        return controllers;
    }

    /**
     * 用反射实例化控制器：路由注册不调用业务方法，因此构造参数传 {@code null} 即可，
     * 避免本用例耦合各用例的替身装配。
     */
    private static Object instantiate(Class<?> controller) {
        try {
            Constructor<?> constructor = controller.getDeclaredConstructors()[0];
            constructor.setAccessible(true);
            return constructor.newInstance(new Object[constructor.getParameterCount()]);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("无法实例化控制器 " + controller.getName(), e);
        }
    }

    /** 取某个控制器在真实路由表里的「路径 → HTTP 方法集合」。 */
    private Map<String, Set<RequestMethod>> routesOf(Class<?> controllerType) {
        Map<String, Set<RequestMethod>> routes = new LinkedHashMap<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry
                : handlerMapping.getHandlerMethods().entrySet()) {
            HandlerMethod handler = entry.getValue();
            if (handler.getBeanType() != controllerType) {
                continue;
            }
            RequestMappingInfo info = entry.getKey();
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String pattern : info.getPatternValues()) {
                routes.computeIfAbsent(pattern, key -> new LinkedHashSet<>()).addAll(methods);
            }
        }
        return routes;
    }
}