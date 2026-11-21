package com.msz.acc.pojo;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import com.msz.acc.pojo.bo.RegisterResult;

/**
 * 契约锚点一致性校验 · 对应 tasks.md 2.20（方案 A：源码锚点扫描 + openapi.yaml 交叉校验）。
 *
 * <p><b>不硬编码映射</b>：schema 集合来自 {@code openapi.yaml} 的 {@code components.schemas}，
 * 类型归属来自源码 javadoc 锚点（{@code openapi <Schema>。} / {@code 无契约}），测试里没有手写对照表或白名单。</p>
 *
 * <p>两条断言：① 每个 {@code type: object} schema 恰好被一个类型锚定，锚点必须指向真实 schema；
 * ② 被锚定类型的 record 组件名集合 ⊆ 该 schema 字段集合，且契约 {@code required} 必现。</p>
 *
 * <p>纯函数 {@link #validateContractAnchors} / {@link #checkResponseSubset} 可用合成输入做反证，
 * 与真实数据的校验互不依赖。</p>
 */
class ContractAnchorTest {

    /** 契约锚点：某 Java 类型声明自己承接哪个 schema。 */
    record Anchor(String typeName, String schema) {
    }

    private static final Pattern SCHEMA_LINE = Pattern.compile("^    ([A-Za-z][A-Za-z0-9]*):\\s*$");
    private static final Pattern TYPE_DECL =
            Pattern.compile("^\\s*public\\s+(?:(?:static|final|abstract|sealed)\\s+)*(record|class)\\s+([A-Za-z0-9_]+)");
    private static final Pattern ANCHOR_IN_JAVADOC =
            Pattern.compile("openapi\\s+`?([A-Z][A-Za-z0-9]*)`?(?![\\w.])");
    private static final Pattern REQUIRED_LINE =
            Pattern.compile("^\\s*required:\\s*\\[\\s*(.*?)\\s*]\\s*$");

    // ---------------------------------------------------------------- 真实数据

    @Test
    @DisplayName("UT-POJO-15: 真实数据——每个对象 schema 恰好一个锚点，且组件字段是契约字段的子集")
    void realSourcesMatchContract() throws IOException {
        Path openapi = resolveOpenapi();
        Map<String, SchemaShape> schemas = parseSchemas(openapi);
        List<Anchor> anchors = parseAnchors(resolveSrcMain(openapi));

        Set<String> objectSchemas = schemas.entrySet().stream()
                .filter(e -> e.getValue().objectSchema())
                .map(Map.Entry::getKey)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));
        Set<String> anchorable = schemas.entrySet().stream()
                .filter(e -> e.getValue().objectLike())
                .map(Map.Entry::getKey)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));

        assertThatCode(() -> validateContractAnchors(schemas.keySet(), anchors, objectSchemas, anchorable))
                .doesNotThrowAnyException();

        for (Anchor anchor : anchors) {
            SchemaShape shape = schemas.get(anchor.schema());
            assertThat(shape)
                    .as("锚点 %s -> %s 必须指向真实 schema", anchor.typeName(), anchor.schema())
                    .isNotNull();
            Set<String> components = recordComponents(resolveSrcMain(openapi), anchor.typeName());
            assertThat(components)
                    .as("类型 %s 未解析到 record 组件", anchor.typeName())
                    .isNotEmpty();
            assertThatCode(() -> checkResponseSubset(anchor.schema(), components,
                    shape.properties(), shape.required()))
                    .doesNotThrowAnyException();
        }
    }

    // ------------------------------------------------------------ 纯函数 + 反证

    @Test
    @DisplayName("UT-POJO-16: 反证——同一 schema 被两个类型锚定必须失败")
    void duplicateAnchorFails() {
        Set<String> schemas = Set.of("RegisterRequest", "RegisterResult");
        Set<String> objects = Set.of("RegisterRequest", "RegisterResult");
        List<Anchor> anchors = List.of(
                new Anchor("RegisterBody", "RegisterRequest"),
                new Anchor("LegacyRegisterBody", "RegisterRequest"),
                new Anchor("RegisterView", "RegisterResult"));

        assertThatThrownBy(() -> validateContractAnchors(schemas, anchors, objects, objects))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("RegisterRequest")
                .hasMessageContaining("2");
    }

    @Test
    @DisplayName("UT-POJO-17: 反证——锚点指向契约中不存在的 schema 必须失败")
    void unknownSchemaFails() {
        Set<String> schemas = Set.of("RegisterRequest");
        List<Anchor> anchors = List.of(new Anchor("GhostView", "NoSuchSchema"));

        assertThatThrownBy(() -> validateContractAnchors(schemas, anchors,
                Set.of("RegisterRequest"), Set.of("RegisterRequest")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("NoSuchSchema");
    }

    @Test
    @DisplayName("UT-POJO-18: 反证——响应类型多出契约未声明字段必须失败")
    void extraComponentFails() {
        assertThatThrownBy(() -> checkResponseSubset("Account",
                Set.of("accountId", "role", "leakedIdNo"),
                Set.of("accountId", "role", "mobile"),
                Set.of("accountId", "role")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("leakedIdNo");
    }

    @Test
    @DisplayName("UT-POJO-19: 反证——契约 required 字段缺失必须失败")
    void missingRequiredFails() {
        assertThatThrownBy(() -> checkResponseSubset("Account",
                Set.of("accountId"),
                Set.of("accountId", "role"),
                Set.of("accountId", "role")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("role");
    }

    // ---------------------------------------------------------------- 纯函数

    /**
     * 断言①：每个对象 schema 恰好被一个类型锚定；锚点必须指向真实 schema。
     *
     * @param schemas    契约中全部 schema 名
     * @param anchors    源码锚点（已排除「无契约」类型）
     * @param objectSchemas 其中 {@code type: object} 的 schema（必须有唯一实现类型）
     */
    static void validateContractAnchors(Set<String> schemas, List<Anchor> anchors,
                                        Set<String> objectSchemas, Set<String> anchorableSchemas) {
        Map<String, List<String>> bySchema = new TreeMap<>();
        for (Anchor anchor : anchors) {
            if (!schemas.contains(anchor.schema())) {
                throw new IllegalStateException(
                        "锚点指向契约中不存在的 schema：" + anchor.typeName() + " -> " + anchor.schema());
            }
            if (!anchorableSchemas.contains(anchor.schema())) {
                throw new IllegalStateException(
                        "锚点指向非对象 schema（枚举等不应有实现类型）："
                                + anchor.typeName() + " -> " + anchor.schema());
            }
            bySchema.computeIfAbsent(anchor.schema(), k -> new ArrayList<>()).add(anchor.typeName());
        }
        for (Map.Entry<String, List<String>> entry : bySchema.entrySet()) {
            if (entry.getValue().size() > 1) {
                throw new IllegalStateException("schema " + entry.getKey() + " 被 " + entry.getValue().size()
                        + " 个类型同时锚定：" + entry.getValue());
            }
        }
        for (String schema : objectSchemas) {
            if (!bySchema.containsKey(schema)) {
                throw new IllegalStateException("对象 schema 没有实现类型锚定：" + schema);
            }
        }
    }

    /** 断言②：组件名 ⊆ 契约字段；契约 required 必现。 */
    static void checkResponseSubset(String schema, Set<String> components,
                                    Set<String> properties, Set<String> required) {
        for (String component : components) {
            if (!properties.contains(component)) {
                throw new IllegalStateException(
                        "schema " + schema + " 的实现类型多出契约未声明字段：" + component);
            }
        }
        for (String req : required) {
            if (!components.contains(req)) {
                throw new IllegalStateException(
                        "schema " + schema + " 的必填字段在实现类型中缺失：" + req);
            }
        }
    }

    // ---------------------------------------------------------------- 解析

    /** 契约中一个 schema 的形态。{@code objectLike} = 直接声明 {@code type: object} 或由 {@code allOf} 组合出对象。 */
    record SchemaShape(boolean objectSchema, boolean objectLike, Set<String> properties, Set<String> required) {
    }

    static Path resolveOpenapi() {
        for (String candidate : new String[]{"docs/openapi.yaml", "services/acc/docs/openapi.yaml"}) {
            Path p = Paths.get(candidate);
            if (Files.isRegularFile(p)) {
                return p;
            }
        }
        Assumptions.abort("找不到 openapi.yaml（工作目录=" + Paths.get("").toAbsolutePath() + "）");
        return null;
    }

    static Path resolveSrcMain(Path openapi) {
        Path parent = openapi.getParent();
        Path moduleRoot = (parent != null && "docs".equals(parent.getFileName() == null ? "" : parent.getFileName().toString()))
                ? parent.getParent() : parent;
        if (moduleRoot != null) {
            Path fromModule = moduleRoot.resolve("src/main/java");
            if (Files.isDirectory(fromModule)) {
                return fromModule;
            }
        }
        for (String candidate : new String[]{"src/main/java", "services/acc/src/main/java"}) {
            Path p = Paths.get(candidate);
            if (Files.isDirectory(p)) {
                return p;
            }
        }
        Assumptions.abort("找不到 src/main/java（openapi=" + openapi.toAbsolutePath()
                + "，工作目录=" + Paths.get("").toAbsolutePath() + "）");
        return null;
    }

    /** 解析 {@code components.schemas} 下 4 空格缩进的 key，并收集各自的 properties / required。 */
    static Map<String, SchemaShape> parseSchemas(Path openapi) throws IOException {
        List<String> lines = Files.readAllLines(openapi, StandardCharsets.UTF_8);
        int schemasStart = -1;
        for (int i = 0; i < lines.size(); i++) {
            if (lines.get(i).trim().equals("schemas:") && indentOf(lines.get(i)) == 2) {
                schemasStart = i;
                break;
            }
        }
        if (schemasStart < 0) {
            throw new IllegalStateException("openapi.yaml 缺少 components.schemas 段：" + openapi);
        }
        Map<String, List<String>> blocks = new TreeMap<>();
        List<String> order = new ArrayList<>();
        for (int i = schemasStart + 1; i < lines.size(); i++) {
            String line = lines.get(i);
            if (line.isBlank()) {
                continue;
            }
            if (indentOf(line) <= 2) {
                break;
            }
            Matcher m = SCHEMA_LINE.matcher(line);
            if (m.matches()) {
                order.add(m.group(1));
            }
        }
        List<Integer> starts = new ArrayList<>();
        for (int i = schemasStart + 1; i < lines.size(); i++) {
            Matcher m = SCHEMA_LINE.matcher(lines.get(i));
            if (m.matches()) {
                starts.add(i);
            }
            if (!lines.get(i).isBlank() && indentOf(lines.get(i)) <= 2) {
                break;
            }
        }
        for (int k = 0; k < starts.size(); k++) {
            int start = starts.get(k);
            int end = lines.size();
            for (int j = start + 1; j < lines.size(); j++) {
                String l = lines.get(j);
                if (l.isBlank()) {
                    continue;
                }
                if (indentOf(l) <= 2) {
                    end = j;
                    break;
                }
            }
            if (k + 1 < starts.size()) {
                end = Math.min(end, starts.get(k + 1));
            }
            blocks.put(order.get(k), List.copyOf(lines.subList(start + 1, end)));
        }
        Map<String, SchemaShape> result = new TreeMap<>();
        for (String name : blocks.keySet()) {
            result.put(name, buildShape(name, blocks, new LinkedHashSet<>()));
        }
        if (result.isEmpty()) {
            throw new IllegalStateException("openapi.yaml 未解析到任何 schema：" + openapi);
        }
        return result;
    }

    /** 单个 schema 的形态；{@code allOf} 里的 {@code $ref} 会递归合并被引用 schema 的字段与 required。 */
    static SchemaShape buildShape(String name, Map<String, List<String>> blocks, Set<String> visiting) {
        List<String> block = blocks.get(name);
        if (block == null) {
            throw new IllegalStateException("schema 引用不存在：" + name);
        }
        boolean object = block.stream().anyMatch(l -> l.trim().equals("type: object"));
        boolean objectLike = object || block.stream().anyMatch(l -> l.trim().equals("allOf:"));
        Set<String> props = new LinkedHashSet<>(propertiesOf(block));
        Set<String> req = new LinkedHashSet<>(requiredOf(block));
        if (visiting.add(name)) {
            for (String ref : refsOf(block)) {
                if (blocks.containsKey(ref)) {
                    SchemaShape parent = buildShape(ref, blocks, visiting);
                    props.addAll(parent.properties());
                    req.addAll(parent.required());
                }
            }
        }
        return new SchemaShape(object, objectLike, props, req);
    }

    /** 提取 block 内所有 {@code $ref: '#/components/schemas/Xxx'} 的 Xxx。 */
    static Set<String> refsOf(List<String> block) {
        Set<String> refs = new LinkedHashSet<>();
        Pattern ref = Pattern.compile("#/components/schemas/([A-Za-z][A-Za-z0-9]*)");
        for (String line : block) {
            Matcher m = ref.matcher(line);
            while (m.find()) {
                refs.add(m.group(1));
            }
        }
        return refs;
    }

    /** properties 段下的字段名：取每个 {@code properties:} 行之后、缩进更深的同层 key（兼容 allOf 嵌套）。 */
    static Set<String> propertiesOf(List<String> block) {
        Set<String> props = new LinkedHashSet<>();
        for (int i = 0; i < block.size(); i++) {
            String line = block.get(i);
            if (!line.trim().equals("properties:")) {
                continue;
            }
            int base = indentOf(line);
            int childIndent = -1;
            for (int j = i + 1; j < block.size(); j++) {
                String child = block.get(j);
                if (child.isBlank()) {
                    continue;
                }
                int indent = indentOf(child);
                if (indent <= base) {
                    break;
                }
                if (childIndent < 0) {
                    childIndent = indent;
                }
                if (indent == childIndent) {
                    Matcher m = Pattern.compile("^\\s*([A-Za-z][A-Za-z0-9_]*):").matcher(child);
                    if (m.find()) {
                        props.add(m.group(1));
                    }
                }
            }
        }
        return props;
    }

    /** 收集 block 内所有 {@code required: [..]} 条目。 */
    static Set<String> requiredOf(List<String> block) {
        Set<String> req = new LinkedHashSet<>();
        for (String line : block) {
            Matcher m = REQUIRED_LINE.matcher(line);
            if (m.matches()) {
                for (String part : m.group(1).split(",")) {
                    String v = part.trim();
                    if (!v.isEmpty()) {
                        req.add(v);
                    }
                }
            }
        }
        return req;
    }

    /**
     * 扫描 {@code src/main/java} 下每个 {@code public record|class} 的 javadoc，提取契约锚点。
     * 标「无契约」的类型不产生锚点。
     */
    static List<Anchor> parseAnchors(Path srcMain) throws IOException {
        List<Anchor> anchors = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(srcMain)) {
            List<Path> files = walk.filter(p -> p.toString().endsWith(".java")).sorted().toList();
            for (Path file : files) {
                List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
                for (int i = 0; i < lines.size(); i++) {
                    Matcher decl = TYPE_DECL.matcher(lines.get(i));
                    if (!decl.find()) {
                        continue;
                    }
                    String typeName = decl.group(2);
                    String javadoc = javadocAbove(lines, i);
                    if (javadoc.isEmpty() || javadoc.contains("无契约")) {
                        continue;
                    }
                    Matcher anchor = ANCHOR_IN_JAVADOC.matcher(javadoc);
                    if (anchor.find()) {
                        anchors.add(new Anchor(typeName, anchor.group(1)));
                    }
                }
            }
        } catch (UncheckedIOException e) {
            throw e.getCause();
        }
        if (anchors.isEmpty()) {
            throw new IllegalStateException("未从 " + srcMain + " 解析到任何契约锚点");
        }
        return anchors;
    }

    /** 取声明处上方的 javadoc 块（允许中间隔注解与空行）。 */
    static String javadocAbove(List<String> lines, int declIndex) {
        int i = declIndex - 1;
        while (i >= 0 && (lines.get(i).isBlank() || lines.get(i).trim().startsWith("@"))) {
            i--;
        }
        if (i < 0 || !lines.get(i).trim().endsWith("*/")) {
            return "";
        }
        int end = i;
        int start = end;
        while (start >= 0 && !lines.get(start).contains("/**")) {
            start--;
        }
        if (start < 0) {
            return "";
        }
        return String.join("\n", lines.subList(start, end + 1));
    }

    /**
     * 从源码解析 record 组件名：定位 {@code public record <typeName>(} 后按括号配对取参数串。
     * 不加载 Class，避开内嵌类型 {@code Outer$Inner} 的二进制名问题。
     */
    static Set<String> recordComponents(Path srcMain, String typeName) throws IOException {
        try (Stream<Path> walk = Files.walk(srcMain)) {
            for (Path file : walk.filter(p -> p.toString().endsWith(".java")).toList()) {
                String source = Files.readString(file, StandardCharsets.UTF_8);
                String marker = "record " + typeName + "(";
                int idx = source.indexOf(marker);
                if (idx < 0) {
                    continue;
                }
                int open = idx + marker.length() - 1;
                int depth = 0;
                int close = -1;
                for (int i = open; i < source.length(); i++) {
                    char c = source.charAt(i);
                    if (c == '(') {
                        depth++;
                    } else if (c == ')') {
                        depth--;
                        if (depth == 0) {
                            close = i;
                            break;
                        }
                    }
                }
                if (close < 0) {
                    throw new IllegalStateException("record " + typeName + " 声明括号不配平：" + file);
                }
                String params = source.substring(open + 1, close);
                Set<String> components = new LinkedHashSet<>();
                int generic = 0;
                StringBuilder token = new StringBuilder();
                List<String> parts = new ArrayList<>();
                for (char c : params.toCharArray()) {
                    if (c == '<') {
                        generic++;
                    } else if (c == '>') {
                        generic--;
                    }
                    if (c == ',' && generic == 0) {
                        parts.add(token.toString());
                        token.setLength(0);
                    } else {
                        token.append(c);
                    }
                }
                if (!token.toString().isBlank()) {
                    parts.add(token.toString());
                }
                for (String part : parts) {
                    String[] words = part.trim().split("\\s+");
                    if (words.length >= 2) {
                        components.add(words[words.length - 1]);
                    }
                }
                return components;
            }
        }
        return Set.of();
    }

    private static int indentOf(String line) {
        int i = 0;
        while (i < line.length() && line.charAt(i) == ' ') {
            i++;
        }
        return i;
    }
}
