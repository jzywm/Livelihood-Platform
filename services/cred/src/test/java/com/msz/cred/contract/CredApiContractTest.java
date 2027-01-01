package com.msz.cred.contract;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.security.CodeSource;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

/**
 * 契约一致性测试（任务 7.2）：{@code services/cred/docs/openapi.yaml} 是唯一契约源，本测试把契约声明的
 * operation 集合与代码实际暴露的 {@code (HTTP 方法, 完整路径)} 集合做<b>集合相等</b>断言（不多不少）。
 *
 * <p><b>契约侧</b>：{@code paths:} 下 15 个前端 operation 与 {@code x-external-interfaces.endpoints} 下 2 个
 * 服务端间 endpoint，共 17 条。契约只读，本测试不改契约、不引 YAML 依赖，按缩进逐行解析（两条规则：
 * 2 空格缩进的 {@code /path:} 键、4 空格缩进的 {@code get|post|put|delete|...:}）。</p>
 *
 * <p><b>代码侧</b>：反射扫描 {@code com.msz.cred.controller} 包下所有 {@code @RestController}（不硬编码类名，
 * 新增 Controller 会被自动纳入比较：多一个 operation 即失败，一个 operation 都没有也失败），读取类级
 * {@code @RequestMapping} 前缀 + 方法级 mapping 注解，拼成完整路径。路径归一：类上有无前缀、方法上有无
 * 前导 {@code /}、重复/尾随 {@code /}、路径变量名（{@code {merchantId}} → {@code {}}）统一处理。</p>
 *
 * <p><b>为何用 {@link AnnotatedElementUtils#findMergedAnnotation} 而不是直接反射</b>：{@code @GetMapping} 等
 * 组合注解的 {@code value}/{@code path} 经 {@code @AliasFor} 归并到 {@code @RequestMapping}，与 Spring MVC
 * 装配 handler mapping 的取值路径一致（{@code RequestMappingHandlerMapping#createRequestMappingInfo}）。</p>
 */
class CredApiContractTest {

    /** 契约 {@code paths:} 下的路径键：恰好 2 空格缩进的 {@code /...:}。 */
    private static final Pattern CONTRACT_PATH_KEY = Pattern.compile("^ {2}(/\\S*):\\s*$");

    /** 契约 {@code paths:} 下的 HTTP 方法键：恰好 4 空格缩进。 */
    private static final Pattern CONTRACT_PATH_METHOD =
            Pattern.compile("^ {4}(get|post|put|delete|patch|head|options|trace):\\s*$");

    /** {@code x-external-interfaces.endpoints} 列表项的 method 行。 */
    private static final Pattern CONTRACT_EXTERNAL_METHOD =
            Pattern.compile("^\\s+- method:\\s*([A-Za-z]+)\\s*$");

    /** {@code x-external-interfaces.endpoints} 列表项的 path 行。 */
    private static final Pattern CONTRACT_EXTERNAL_PATH = Pattern.compile("^\\s+path:\\s*(/\\S*)\\s*$");

    /** 路径变量归一：{@code {merchantId}} / {@code {personId}} / {@code {subjectId}} 一律视为 {@code {}}。 */
    private static final Pattern PATH_VARIABLE = Pattern.compile("\\{[^/}]+}");

    private static final Pattern MULTI_SLASH = Pattern.compile("/{2,}");

    private static final String CONTROLLER_PACKAGE = "com.msz.cred.controller";

    private static final int EXPECTED_FRONTEND_OPERATIONS = 15;

    private static final int EXPECTED_EXTERNAL_ENDPOINTS = 2;

    private static final int EXPECTED_TOTAL_OPERATIONS = 17;

    @Test
    void contractDeclaresFourteenFrontendOperationsAndTwoServerSideEndpoints() throws IOException {
        List<String> lines = Files.readAllLines(CredContractTest.contractPath());
        Set<String> frontend = contractPathOperations(lines);
        Set<String> external = contractExternalOperations(lines);
        Set<String> contract = union(frontend, external);

        System.out.println("[CRED-CONTRACT] 契约 paths: 下前端 operation " + frontend.size() + " 条：");
        frontend.forEach(op -> System.out.println("  - " + op));
        System.out.println("[CRED-CONTRACT] 契约 x-external-interfaces 下服务端间 endpoint "
                + external.size() + " 条：");
        external.forEach(op -> System.out.println("  - " + op));
        System.out.println("[CRED-CONTRACT] 契约 operation 总计 " + contract.size() + " 条（路径变量归一为 {} 后 "
                + normalized(contract).size() + " 条）");

        assertThat(frontend)
                .as("契约 paths: 下前端 operation 应为 15 个（原 14 个 + 商户审核 POST /cred/merchants/{merchantId}/review）")
                .hasSize(EXPECTED_FRONTEND_OPERATIONS);
        assertThat(external)
                .as("契约 x-external-interfaces.endpoints 应为 2 个服务端间 endpoint（评分事件上报 + 供应商回写）")
                .hasSize(EXPECTED_EXTERNAL_ENDPOINTS);
        assertThat(contract)
                .as("契约 operation 总数应为 15 + 2 = 17（且两段之间无重复）")
                .hasSize(EXPECTED_TOTAL_OPERATIONS);
        assertThat(normalized(contract))
                .as("契约 17 条 operation 归一后仍应为 17 条（路径变量名不同不得被合并）")
                .hasSize(EXPECTED_TOTAL_OPERATIONS);
    }

    @Test
    void controllerMappingsEqualContractOperationsExactly() throws IOException {
        Set<String> contract = contractOperations();
        Map<String, Set<String>> byController = controllerOperations();

        Set<String> code = new TreeSet<>();
        byController.values().forEach(code::addAll);

        System.out.println("[CRED-CONTRACT] 反射扫描 " + CONTROLLER_PACKAGE + " 下 @" + RestController.class.getSimpleName()
                + " 共 " + byController.size() + " 个：" + byController.keySet());
        byController.forEach((type, ops) -> {
            System.out.println("  - " + type + " → " + ops.size() + " 个 mapping");
            ops.forEach(op -> System.out.println("      " + op));
        });
        System.out.println("[CRED-CONTRACT] 代码侧 operation 共 " + code.size() + " 条：");
        code.forEach(op -> System.out.println("  - " + op));

        Set<String> missing = new TreeSet<>(contract);
        missing.removeAll(code);
        Set<String> extra = new TreeSet<>(code);
        extra.removeAll(contract);

        assertThat(missing)
                .as("代码侧缺失的契约 operation（契约有、代码没有；每条即一个未暴露的接口）")
                .isEmpty();
        assertThat(extra)
                .as("代码侧多出的 operation（代码有、契约没有；每条即一个未登记的接口）")
                .isEmpty();
        assertThat(contract)
                .as("契约侧 operation 数（15 前端 + 2 服务端间）")
                .hasSize(EXPECTED_TOTAL_OPERATIONS);
        assertThat(code)
                .as("代码侧 operation 数")
                .hasSize(EXPECTED_TOTAL_OPERATIONS);
        assertThat(code)
                .as("代码侧 (HTTP 方法, 路径) 集合必须与契约 17 条逐一相等（不多不少）")
                .containsExactlyInAnyOrderElementsOf(contract);

        assertThat(byController.keySet())
                .as("未扫描到任何 @RestController，契约一致性无从比较")
                .isNotEmpty();
        List<String> withoutMapping = byController.entrySet().stream()
                .filter(entry -> entry.getValue().isEmpty())
                .map(Map.Entry::getKey)
                .sorted()
                .toList();
        assertThat(withoutMapping)
                .as("每个 @RestController 必须至少暴露一个 operation（否则新增 Controller 会被漏检）")
                .isEmpty();
    }

    // ------------------------------------------------------------------ 契约侧解析

    /** 契约 17 条 operation 的并集（每次重新读文件，保证契约只读且断言基于当次内容）；路径变量归一为 {@code {}}。 */
    private static Set<String> contractOperations() throws IOException {
        List<String> lines = Files.readAllLines(CredContractTest.contractPath());
        return normalized(union(contractPathOperations(lines), contractExternalOperations(lines)));
    }

    /** 把 {@code (HTTP 方法, 原始路径)} 归一为 {@code (HTTP 方法, 归一路径)}，供与代码侧同口径比较。 */
    private static Set<String> normalized(Set<String> operations) {
        Set<String> result = new TreeSet<>();
        for (String operation : operations) {
            int separator = operation.indexOf(' ');
            if (separator < 0) {
                throw new IllegalStateException("operation 缺少 HTTP 方法前缀：" + operation);
            }
            result.add(operation.substring(0, separator + 1)
                    + normalizePath(operation.substring(separator + 1)));
        }
        return result;
    }

    /** 解析 {@code paths:} 段落：2 空格缩进的 {@code /path:} 键 + 4 空格缩进的 HTTP 方法键。 */
    private static Set<String> contractPathOperations(List<String> lines) {
        Set<String> operations = new TreeSet<>();
        boolean inPaths = false;
        String currentPath = null;
        for (String line : lines) {
            if (line.equals("paths:")) {
                inPaths = true;
                currentPath = null;
                continue;
            }
            if (!inPaths) {
                continue;
            }
            if (!line.isEmpty() && !Character.isWhitespace(line.charAt(0))) {
                // 回到顶层键（components: / x-external-interfaces: …），paths 段落结束。
                break;
            }
            Matcher pathKey = CONTRACT_PATH_KEY.matcher(line);
            if (pathKey.matches()) {
                currentPath = pathKey.group(1);
                continue;
            }
            Matcher pathMethod = CONTRACT_PATH_METHOD.matcher(line);
            if (pathMethod.matches()) {
                if (currentPath == null) {
                    throw new IllegalStateException("契约解析失败：HTTP 方法行之前没有路径键 → " + line);
                }
                String operation = pathMethod.group(1).toUpperCase(Locale.ROOT) + " " + currentPath;
                if (!operations.add(operation)) {
                    throw new IllegalStateException("契约重复声明 operation：" + operation);
                }
            }
        }
        if (!inPaths && operations.isEmpty()) {
            throw new IllegalStateException("契约解析失败：未找到 paths: 段落");
        }
        return operations;
    }

    /** 解析 {@code x-external-interfaces.endpoints} 段落：{@code - method:} 与 {@code path:} 成对出现。 */
    private static Set<String> contractExternalOperations(List<String> lines) {
        Set<String> operations = new TreeSet<>();
        boolean inSection = false;
        boolean inEndpoints = false;
        String pendingMethod = null;
        for (String line : lines) {
            if (line.equals("x-external-interfaces:")) {
                inSection = true;
                continue;
            }
            if (!inSection) {
                continue;
            }
            if (!line.isEmpty() && !Character.isWhitespace(line.charAt(0))) {
                break;
            }
            if (line.equals("  endpoints:")) {
                inEndpoints = true;
                continue;
            }
            if (!inEndpoints) {
                continue;
            }
            Matcher method = CONTRACT_EXTERNAL_METHOD.matcher(line);
            if (method.matches()) {
                pendingMethod = method.group(1).toUpperCase(Locale.ROOT);
                continue;
            }
            Matcher path = CONTRACT_EXTERNAL_PATH.matcher(line);
            if (path.matches()) {
                if (pendingMethod == null) {
                    throw new IllegalStateException("契约解析失败：endpoint 的 path 之前缺少 method → " + line);
                }
                String operation = pendingMethod + " " + path.group(1);
                if (!operations.add(operation)) {
                    throw new IllegalStateException("契约重复声明 external endpoint：" + operation);
                }
                pendingMethod = null;
            }
        }
        if (pendingMethod != null) {
            throw new IllegalStateException("契约解析失败：endpoint 的 method 之后缺少 path → " + pendingMethod);
        }
        return operations;
    }

    private static Set<String> union(Set<String> left, Set<String> right) {
        Set<String> all = new TreeSet<>(left);
        all.addAll(right);
        return all;
    }

    // ------------------------------------------------------------------ 代码侧反射

    /** 扫描控制器包下所有生产用 {@code @RestController}：类名 → 该类暴露的 (HTTP 方法, 完整路径) 集合。 */
    private static Map<String, Set<String>> controllerOperations() {
        ClassPathScanningCandidateComponentProvider scanner =
                new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));

        Map<String, Set<String>> byController = new LinkedHashMap<>();
        List<String> excluded = new ArrayList<>();
        for (BeanDefinition candidate : scanner.findCandidateComponents(CONTROLLER_PACKAGE)) {
            String className = candidate.getBeanClassName();
            Class<?> type;
            try {
                type = Class.forName(className);
            } catch (ClassNotFoundException e) {
                throw new IllegalStateException("扫描到的 Controller 无法加载：" + className, e);
            }
            if (!isProductionController(type)) {
                // 例：GlobalExceptionHandlerTest 内 @RestController 静态夹具（src/test 专用，不属生产契约面）。
                excluded.add(className);
                continue;
            }
            byController.put(type.getSimpleName(), mappingsOf(type));
        }
        System.out.println("[CRED-CONTRACT] 已排除非生产（src/test 夹具）Controller " + excluded.size() + " 个：" + excluded);
        return byController;
    }

    /**
     * 生产 Controller 判定：只比较 {@code src/main} 编译产物。测试源（{@code target/test-classes}）里的
     * {@code @RestController} 夹具是故障注入桩，不构成对外契约；兼按「嵌套在 *Test 内」兜底识别，
     * 避免依赖某一构建布局。
     */
    private static boolean isProductionController(Class<?> type) {
        Class<?> enclosing = type.getEnclosingClass();
        while (enclosing != null) {
            if (enclosing.getSimpleName().endsWith("Test") || enclosing.getSimpleName().endsWith("Tests")) {
                return false;
            }
            enclosing = enclosing.getEnclosingClass();
        }
        CodeSource codeSource = type.getProtectionDomain().getCodeSource();
        if (codeSource == null || codeSource.getLocation() == null) {
            return true;
        }
        String location = codeSource.getLocation().getPath().replace('\\', '/');
        return !location.contains("/test-classes");
    }

    /** 读取一个 Controller 的类级前缀 + 方法级 mapping，归一后返回其 operation 集合。 */
    private static Set<String> mappingsOf(Class<?> type) {
        List<String> prefixes = pathsOf(AnnotatedElementUtils.findMergedAnnotation(type, RequestMapping.class));
        if (prefixes.isEmpty()) {
            prefixes = List.of("");
        }

        Set<String> operations = new TreeSet<>();
        for (Method method : methodsOf(type)) {
            RequestMapping mapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
            if (mapping == null) {
                continue;
            }
            List<String> paths = pathsOf(mapping);
            if (paths.isEmpty()) {
                // 方法级 mapping 未写路径（如 PersonController#onboard 的 @PostMapping）→ 仅用类级前缀。
                paths = List.of("");
            }
            RequestMethod[] verbs = mapping.method();
            if (verbs.length == 0) {
                throw new IllegalStateException("无法判定 HTTP 方法：" + type.getSimpleName() + "#" + method.getName()
                        + " 的方法级 @RequestMapping 未声明 method（契约比对需要明确的 HTTP 方法）");
            }
            for (String prefix : prefixes) {
                for (String path : paths) {
                    String fullPath = joinPath(prefix, path);
                    for (RequestMethod verb : verbs) {
                        operations.add(verb.name() + " " + fullPath);
                    }
                }
            }
        }
        return operations;
    }

    /** 全类层次的方法（含继承来的 public/protected/private），跳过编译器合成方法。 */
    private static List<Method> methodsOf(Class<?> type) {
        List<Method> methods = new ArrayList<>();
        for (Class<?> current = type; current != null && current != Object.class; current = current.getSuperclass()) {
            for (Method method : current.getDeclaredMethods()) {
                if (method.isSynthetic() || method.isBridge()) {
                    continue;
                }
                methods.add(method);
            }
        }
        return methods;
    }

    private static List<String> pathsOf(RequestMapping mapping) {
        if (mapping == null) {
            return List.of();
        }
        String[] declared = mapping.path().length > 0 ? mapping.path() : mapping.value();
        List<String> paths = new ArrayList<>(declared.length);
        for (String path : declared) {
            paths.add(path);
        }
        return paths;
    }

    /**
     * 拼接类级前缀与方法级路径：处理「类上无前缀」「方法上无前导 {@code /}」「前缀带尾随 {@code /}」、
     * 连续 {@code /} 与尾随 {@code /}，并把路径变量名归一为 {@code {}}。
     */
    private static String joinPath(String classPrefix, String methodPath) {
        String prefix = classPrefix == null ? "" : classPrefix.trim();
        String path = methodPath == null ? "" : methodPath.trim();

        String joined;
        if (prefix.isEmpty()) {
            joined = path;
        } else if (path.isEmpty()) {
            joined = prefix;
        } else {
            String normalizedPrefix = prefix.endsWith("/") ? prefix.substring(0, prefix.length() - 1) : prefix;
            joined = normalizedPrefix + (path.startsWith("/") ? path : "/" + path);
        }
        if (!joined.startsWith("/")) {
            joined = "/" + joined;
        }
        return normalizePath(joined);
    }

    /** 路径归一：连续 {@code /} 折叠、去掉尾随 {@code /}、路径变量名统一为 {@code {}}。 */
    private static String normalizePath(String path) {
        String normalized = MULTI_SLASH.matcher(path.trim()).replaceAll("/");
        if (normalized.length() > 1 && normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return PATH_VARIABLE.matcher(normalized).replaceAll("{}");
    }
}