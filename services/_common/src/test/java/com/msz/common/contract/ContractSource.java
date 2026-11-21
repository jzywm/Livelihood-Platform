package com.msz.common.contract;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 公共契约 {@code services/_common/openapi.yaml} 的最小结构读取（tasks 6.1）。
 *
 * <p>只用 JDK：不引 YAML 库、不改 pom。做法是按缩进做行扫描——本文件只由 {@code components}
 * 下的三段（schemas / parameters / responses）构成，层级固定为「2 空格段 → 4 空格条目 →
 * 更深缩进为该条目内容」，所以正则 + 缩进归属即可稳定切出条目，不需要通用 YAML 能力。</p>
 *
 * <p>解析结果是「契约侧事实」的唯一来源，测试侧不再手抄 schema 内容。</p>
 */
final class ContractSource {

    /** 契约在仓库中的固定相对位置。 */
    static final String CONTRACT_RELATIVE = "services/_common/openapi.yaml";

    /** 可选的契约路径覆盖（系统属性），默认按工作目录向上查找。 */
    static final String OVERRIDE_PROPERTY = "msz.contract.openapi";

    private static final Pattern RESPONSE_CODE = Pattern.compile("^\\s+code:\\s*(\\d+)\\s*$");

    private final Path file;
    private final Map<String, Map<String, List<String>>> sections;

    private ContractSource(Path file, Map<String, Map<String, List<String>>> sections) {
        this.file = file;
        this.sections = sections;
    }

    static ContractSource load() {
        Path path = locate();
        try {
            return parse(path, Files.readAllLines(path, StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new UncheckedIOException("读取公共契约失败: " + path, e);
        }
    }

    /** 契约定位：优先系统属性覆盖，否则从工作目录逐级向上找 {@value #CONTRACT_RELATIVE}。 */
    static Path locate() {
        String override = System.getProperty(OVERRIDE_PROPERTY);
        if (override != null && !override.isBlank()) {
            Path candidate = Paths.get(override).toAbsolutePath();
            if (!Files.isRegularFile(candidate)) {
                throw new IllegalStateException(
                        "系统属性 " + OVERRIDE_PROPERTY + " 指向的契约文件不存在: " + candidate);
            }
            return candidate;
        }
        List<Path> tried = new ArrayList<>();
        for (Path dir = Paths.get("").toAbsolutePath(); dir != null; dir = dir.getParent()) {
            Path candidate = dir.resolve("services").resolve("_common").resolve("openapi.yaml");
            tried.add(candidate);
            if (Files.isRegularFile(candidate) && looksLikeContract(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("未找到公共契约 " + CONTRACT_RELATIVE
                + "（工作目录 " + Paths.get("").toAbsolutePath() + "），已尝试: " + tried);
    }

    private static boolean looksLikeContract(Path candidate) {
        try {
            String text = Files.readString(candidate, StandardCharsets.UTF_8);
            return text.contains("components:") && text.contains("schemas:");
        } catch (IOException e) {
            return false;
        }
    }

    static ContractSource parse(Path path, List<String> rawLines) {
        Map<String, Map<String, List<String>>> sections = new LinkedHashMap<>();
        String section = null;
        String item = null;
        for (String raw : rawLines) {
            String line = stripComment(raw);
            if (line.isBlank()) {
                continue;
            }
            int indent = indentOf(line);
            String trimmed = line.substring(indent);
            if (indent == 2 && trimmed.endsWith(":")) {
                section = unquote(trimmed.substring(0, trimmed.length() - 1));
                sections.computeIfAbsent(section, key -> new LinkedHashMap<>());
                item = null;
            } else if (indent == 4 && trimmed.endsWith(":") && section != null) {
                item = unquote(trimmed.substring(0, trimmed.length() - 1));
                sections.get(section).put(item, new ArrayList<>());
            } else if (indent > 4 && section != null && item != null) {
                sections.get(section).get(item).add(line);
            }
        }
        return new ContractSource(path, sections);
    }

    Path file() {
        return file;
    }

    Set<String> schemaNames() {
        return names("schemas");
    }

    Set<String> responseNames() {
        return names("responses");
    }

    Optional<SchemaView> schema(String name) {
        return item("schemas", name).map(lines -> new SchemaView(name, lines));
    }

    Optional<ParameterView> parameter(String name) {
        return item("parameters", name).map(lines -> new ParameterView(name, lines));
    }

    Optional<ResponseView> response(String name) {
        return item("responses", name).map(ResponseView::new);
    }

    private Set<String> names(String section) {
        return new LinkedHashSet<>(sections.getOrDefault(section, Map.of()).keySet());
    }

    private Optional<List<String>> item(String section, String name) {
        return Optional.ofNullable(sections.getOrDefault(section, Map.of()).get(name));
    }

    // ---------- 行扫描基础工具 ----------

    static int indentOf(String line) {
        int indent = 0;
        while (indent < line.length() && line.charAt(indent) == ' ') {
            indent++;
        }
        return indent;
    }

    /** 去掉行尾注释，但跳过引号内内容（本契约的 pattern/$ref 值里可能含 '#'）。 */
    static String stripComment(String line) {
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '\'' || c == '"') {
                i++;
                while (i < line.length() && line.charAt(i) != c) {
                    i++;
                }
                continue;
            }
            if (c == '#' && i > 0 && Character.isWhitespace(line.charAt(i - 1))) {
                return line.substring(0, i);
            }
        }
        return line;
    }

    static String unquote(String value) {
        String trimmed = value.trim();
        if (trimmed.length() >= 2) {
            char first = trimmed.charAt(0);
            char last = trimmed.charAt(trimmed.length() - 1);
            if ((first == '\'' || first == '"') && first == last) {
                return trimmed.substring(1, trimmed.length() - 1);
            }
        }
        return trimmed;
    }

    /** 行的键名（冒号前部分）；无冒号返回空串。 */
    static String keyOf(String line) {
        int colon = line.indexOf(':');
        if (colon < 0) {
            return "";
        }
        return unquote(line.substring(indentOf(line), colon));
    }

    /** 键后的值（已去引号）。 */
    static String valueOf(String line) {
        int colon = line.indexOf(':');
        if (colon < 0) {
            return "";
        }
        return unquote(line.substring(colon + 1));
    }

    /** 取 {@code key:} 之后的更深一层缩进行（直到缩进回落到该键或更浅）。 */
    static List<String> block(List<String> lines, String wanted, int keyIndent) {
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);
            if (indentOf(line) != keyIndent || !keyOf(line).equals(wanted)) {
                continue;
            }
            List<String> inner = new ArrayList<>();
            for (int j = i + 1; j < lines.size(); j++) {
                String following = lines.get(j);
                if (following.isBlank()) {
                    continue;
                }
                if (indentOf(following) <= keyIndent) {
                    break;
                }
                inner.add(following);
            }
            return inner;
        }
        return List.of();
    }

    /** 某缩进层上的标量键值。 */
    static Optional<String> scalar(List<String> lines, String wanted, int keyIndent) {
        for (String line : lines) {
            if (indentOf(line) == keyIndent && keyOf(line).equals(wanted)) {
                return Optional.of(valueOf(line));
            }
        }
        return Optional.empty();
    }

    // ---------- 视图 ----------

    /** {@code components.schemas} 下的一条 schema 条目。 */
    static final class SchemaView {

        private final String name;
        private final List<String> lines;

        SchemaView(String name, List<String> lines) {
            this.name = name;
            this.lines = lines;
        }

        String name() {
            return name;
        }

        Optional<String> type() {
            return scalar(lines, "type", 6);
        }

        Optional<String> pattern() {
            return scalar(lines, "pattern", 6);
        }

        Optional<Integer> minLength() {
            return intScalar("minLength");
        }

        Optional<Integer> maxLength() {
            return intScalar("maxLength");
        }

        /** object schema 的字段名集合（{@code properties:} 下一层键）。 */
        Set<String> properties() {
            Set<String> names = new LinkedHashSet<>();
            for (String line : block(lines, "properties", 6)) {
                int indent = indentOf(line);
                String trimmed = line.substring(indent);
                if (indent == 8 && trimmed.endsWith(":") && !trimmed.startsWith("-")) {
                    names.add(unquote(trimmed.substring(0, trimmed.length() - 1)));
                }
            }
            return names;
        }

        Set<String> required() {
            Set<String> names = new LinkedHashSet<>();
            for (String line : block(lines, "required", 6)) {
                String trimmed = line.substring(indentOf(line));
                if (trimmed.startsWith("- ")) {
                    names.add(unquote(trimmed.substring(2)));
                }
            }
            return names;
        }

        /** 整数 enum 的取值集合（ErrorCode 这类标量 schema 用）。 */
        Set<Integer> enumValues() {
            Set<Integer> values = new LinkedHashSet<>();
            for (String line : block(lines, "enum", 6)) {
                String trimmed = line.substring(indentOf(line));
                if (trimmed.startsWith("- ")) {
                    values.add(Integer.valueOf(unquote(trimmed.substring(2))));
                }
            }
            return values;
        }

        private Optional<Integer> intScalar(String key) {
            return scalar(lines, key, 6).map(Integer::valueOf);
        }
    }

    /** {@code components.parameters} 下的一条参数条目。 */
    static final class ParameterView {

        private final String name;
        private final List<String> lines;

        ParameterView(String name, List<String> lines) {
            this.name = name;
            this.lines = lines;
        }

        String name() {
            return name;
        }

        /** 参数实际名（头名/查询名）。 */
        Optional<String> parameterName() {
            return scalar(lines, "name", 6);
        }

        Optional<String> in() {
            return scalar(lines, "in", 6);
        }

        Optional<String> schemaRef() {
            return scalar(block(lines, "schema", 6), "$ref", 8);
        }
    }

    /** {@code components.responses} 下的一条响应条目。 */
    static final class ResponseView {

        private final List<String> lines;

        ResponseView(List<String> lines) {
            this.lines = lines;
        }

        /** 响应 example 里的业务码（本契约每条响应都以 example.code 给出）。 */
        Optional<Integer> exampleCode() {
            for (String line : lines) {
                Matcher matcher = RESPONSE_CODE.matcher(line);
                if (matcher.matches()) {
                    return Optional.of(Integer.valueOf(matcher.group(1)));
                }
            }
            return Optional.empty();
        }
    }
}
