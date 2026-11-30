package com.msz.trade.application.review;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.msz.trade.pojo.vo.ItemReviewPageView;
import com.msz.trade.pojo.vo.ItemReviewView;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;

/**
 * 任务 7.2 的 <b>schema 断言</b>：逐字段证明本服务内部读响应与 PROD 契约
 * {@code ItemReviewPage} / {@code ItemReviewView} 的字段名、类型、必填性一致。
 *
 * <p><b>为什么必须读 PROD 的 openapi.yaml 而不是手抄一份字段表</b>：手抄的断言只能证明
 * 「我按我记得的写」，契约升版后断言会与真实契约一起漂移；本用例直接解析
 * {@code services/prod/docs/openapi.yaml}，把 PROD 契约当作唯一事实来源。</p>
 *
 * <p><b>断言三件事</b>：</p>
 * <ol>
 *   <li>字段名集合逐一相等（不多字段、不少字段）；</li>
 *   <li>每个字段的 JSON 类型与 YAML {@code type} 一致（string→文本、integer→整数、
 *       array→数组、object→对象）；</li>
 *   <li>PROD 的 {@code required} 列表全部出现在响应里（可空字段 {@code positiveRate} 也回，
 *       但不在 required 中断言其必填）。</li>
 * </ol>
 */
@DisplayName("任务 7.2：内部评价读 schema 与 PROD ItemReviewPage 逐字段一致")
class ItemReviewSchemaTest {

    private static final ObjectMapper JSON = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    @Test
    @DisplayName("ItemReviewPage：字段名 / 类型 / required 与 PROD 契约逐项一致")
    void itemReviewPageSchemaMatchesProdContract() throws IOException {
        Map<String, Object> prod = prodSchema("ItemReviewPage");
        JsonNode actual = JSON.valueToTree(samplePage());

        assertFieldNamesMatch(prod, actual, "ItemReviewPage");
        assertTypesMatch(prod, actual, "ItemReviewPage");
        assertRequiredPresent(prod, actual, "ItemReviewPage");
    }

    @Test
    @DisplayName("ItemReviewView：字段名 / 类型 / required 与 PROD 契约逐项一致")
    void itemReviewViewSchemaMatchesProdContract() throws IOException {
        Map<String, Object> prod = prodSchema("ItemReviewView");
        JsonNode actual = JSON.valueToTree(samplePage().items().get(0));

        assertFieldNamesMatch(prod, actual, "ItemReviewView");
        assertTypesMatch(prod, actual, "ItemReviewView");
        assertRequiredPresent(prod, actual, "ItemReviewView");
    }

    // ------------------------------------------------------------------
    // 断言实现
    // ------------------------------------------------------------------

    private static void assertFieldNamesMatch(Map<String, Object> prod, JsonNode actual, String schemaName) {
        Map<String, Object> properties = propertiesOf(prod, schemaName);
        Set<String> expected = new TreeSet<>(properties.keySet());
        Set<String> actualNames = new TreeSet<>();
        actual.fieldNames().forEachRemaining(actualNames::add);
        assertThat(actualNames)
                .as("%s 字段名必须与 PROD 契约逐一一致（不多不少）", schemaName)
                .isEqualTo(expected);
    }

    private static void assertTypesMatch(Map<String, Object> prod, JsonNode actual, String schemaName) {
        Map<String, Object> properties = propertiesOf(prod, schemaName);
        for (Map.Entry<String, Object> entry : properties.entrySet()) {
            String field = entry.getKey();
            String yamlType = String.valueOf(asMap(entry.getValue(), schemaName + "." + field).get("type"));
            JsonNode value = actual.get(field);
            assertThat(value).as("%s.%s 必须存在", schemaName, field).isNotNull();
            boolean matches = switch (yamlType) {
                case "string" -> value.isTextual();
                case "integer" -> value.isIntegralNumber();
                case "number" -> value.isNumber();
                case "array" -> value.isArray();
                case "object" -> value.isObject();
                case "boolean" -> value.isBoolean();
                default -> false;
            };
            assertThat(matches)
                    .as("%s.%s 的 YAML 类型 %s 与响应 JSON 类型 %s 不一致", schemaName, field, yamlType,
                            value.getNodeType())
                    .isTrue();
        }
    }

    private static void assertRequiredPresent(Map<String, Object> prod, JsonNode actual, String schemaName) {
        Object requiredRaw = prod.get("required");
        List<String> required = new ArrayList<>();
        if (requiredRaw instanceof List<?> list) {
            for (Object item : list) {
                required.add(String.valueOf(item));
            }
        }
        assertThat(required).as("%s 的 required 不应为空（契约声明过必填）", schemaName).isNotEmpty();
        for (String field : required) {
            assertThat(actual.has(field))
                    .as("%s 的 required 字段 %s 必须出现在响应中", schemaName, field)
                    .isTrue();
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> propertiesOf(Map<String, Object> schema, String schemaName) {
        Object properties = schema.get("properties");
        assertThat(properties).as("%s 缺少 properties", schemaName).isNotNull();
        return (Map<String, Object>) properties;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object value, String path) {
        assertThat(value).as("%s 必须是对象", path).isInstanceOf(Map.class);
        return (Map<String, Object>) value;
    }

    // ------------------------------------------------------------------
    // PROD 契约加载
    // ------------------------------------------------------------------

    /**
     * 从 {@code services/prod/docs/openapi.yaml} 读取指定 schema 定义。
     *
     * <p>测试工作目录是模块目录（{@code services/trade}），故从当前目录向上找到仓库根，
     * 再拼 {@code services/prod/docs/openapi.yaml}；找不到即失败（不允许静默跳过——
     * 跳过就等于没有 schema 断言）。</p>
     */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> prodSchema(String schemaName) throws IOException {
        Path path = locateProdOpenapi();
        String text = Files.readString(path);
        Map<String, Object> root = new Yaml().load(text);
        Map<String, Object> components = asMap(root.get("components"), "components");
        Map<String, Object> schemas = asMap(components.get("schemas"), "components.schemas");
        return asMap(schemas.get(schemaName), "components.schemas." + schemaName);
    }

    private static Path locateProdOpenapi() {
        Path current = Path.of("").toAbsolutePath();
        for (Path cursor = current; cursor != null; cursor = cursor.getParent()) {
            Path direct = cursor.resolve("services").resolve("prod").resolve("docs").resolve("openapi.yaml");
            if (Files.isRegularFile(direct)) {
                return direct;
            }
            Path sibling = cursor.resolve("prod").resolve("docs").resolve("openapi.yaml");
            if (Files.isRegularFile(sibling)) {
                return sibling;
            }
        }
        throw new IllegalStateException("找不到 services/prod/docs/openapi.yaml（测试工作目录=" + current + "）");
    }

    // ------------------------------------------------------------------
    // 样例响应
    // ------------------------------------------------------------------

    /** 一条「有评价」的合法响应（字段值不重要，类型才是断言对象）。 */
    private static ItemReviewPageView samplePage() {
        ItemReviewView item = new ItemReviewView(
                "trev_1001",
                "O-770001",
                5,
                "到货快，包装完好",
                "用户***01",
                LocalDateTime.of(2026, 11, 25, 10, 30));
        return new ItemReviewPageView(
                "item_20260901001",
                1,
                "1.0000",
                1,
                20,
                1,
                List.of(item));
    }
}