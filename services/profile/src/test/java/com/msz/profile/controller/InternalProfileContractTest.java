package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.InMemoryProfileStateDao;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import com.msz.profile.pojo.entity.Profile;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.2 的契约用例：内部读响应<b>逐字段</b>比对
 * {@code services/profile/docs/openapi.yaml} 的 {@code x-external-interfaces} 附录（v1.3.0）。
 *
 * <p><b>契约基线（逐项落在断言里）</b></p>
 * <ul>
 *   <li>envelope 五键：{@code code} / {@code message} / {@code data} / {@code traceId} / {@code timestamp}；</li>
 *   <li>POST {@code data} 的 {@code required} 四项：{@code minorFlag}（boolean）/ {@code ageBand}
 *       （string 或 null）/ {@code weights}（array）/ {@code personalized}（boolean）；</li>
 *   <li>{@code weights[]} 的 {@code required} 六项：{@code factorCode}（string）/ {@code weight}
 *       （number）/ {@code source}（enum {@code PROFILE_TAG|HABIT|HABIT_FACTOR}）/ {@code confidence}
 *       （number 或 null）/ {@code sampleSize}（integer 或 null）/ <b>{@code evidence}（string）</b>；</li>
 *   <li>空画像：仍是四项、{@code weights} 为 {@code []}（<b>不是</b> null、不是 4xx/5xx）；</li>
 *   <li>字段名一律 camelCase（附录明确要求；兼容字段 {@code account_id} 只在入参侧存在）。</li>
 * </ul>
 *
 * <p><b>「evidence 非字符串时被拒绝」</b>：响应侧证据恒为我们拼出的字符串，因此用例断言每条
 * {@code evidence} 都是 JSON 文本节点；同时覆盖「库内标签维度不是字符串」的脏数据——该维度被丢弃，
 * 不会把对象/数组塞进 {@code evidence}。</p>
 */
class InternalProfileContractTest {

    private static final long ACCOUNT = 20260825001L;
    private static final String TRACE_ID = "g4-contract-5f2b9c1e";
    private static final String INTERNAL_TOKEN = "g4-internal-token";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String TAGS =
            "[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                    + "{\"name\":\"职业\",\"value\":\"餐饮经营者\",\"source\":\"MANUAL\"}]";

    /** 附录 POST {@code data} 的 required 四项（camelCase）。 */
    private static final Set<String> POST_DATA_FIELDS =
            new LinkedHashSet<>(List.of("minorFlag", "ageBand", "weights", "personalized"));

    /** 附录 {@code weights[]} 元素的 required 六项（camelCase）。 */
    private static final Set<String> WEIGHT_FIELDS = new LinkedHashSet<>(List.of(
            "factorCode", "weight", "source", "confidence", "sampleSize", "evidence"));

    /** 附录 {@code source} 枚举三值。 */
    private static final Set<String> SOURCE_ENUM =
            new LinkedHashSet<>(List.of("PROFILE_TAG", "HABIT", "HABIT_FACTOR"));

    private InMemoryProfileStateDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        mvc = mvcOf(store);
        store.seedProfile(profileOf(TAGS));
    }

    @Test
    @DisplayName("6.2 POST：envelope 五键 + data 四项 + weights 六字段逐一比对附录")
    void postMatchesContractFieldByField() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode body = json(result);
        assertThat(fieldNames(body)).containsExactlyInAnyOrder(
                "code", "message", "data", "traceId", "timestamp");
        assertThat(body.get("code").asInt()).isZero();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);

        JsonNode data = body.path("data");
        assertThat(fieldNames(data)).isEqualTo(POST_DATA_FIELDS);
        assertThat(data.path("minorFlag").isBoolean()).isTrue();
        assertThat(data.path("ageBand").isNull() || data.path("ageBand").isTextual()).isTrue();
        assertThat(data.path("weights").isArray()).isTrue();
        assertThat(data.path("personalized").isBoolean()).isTrue();

        JsonNode weights = data.path("weights");
        assertThat(weights).isNotEmpty();
        for (JsonNode weight : weights) {
            assertThat(fieldNames(weight)).as("weights 元素六字段齐全").isEqualTo(WEIGHT_FIELDS);
            assertThat(weight.path("factorCode").isTextual()).isTrue();
            assertThat(weight.path("factorCode").asText()).isNotBlank();
            assertThat(weight.path("weight").isNumber()).isTrue();
            assertThat(weight.path("source").isTextual()).isTrue();
            assertThat(SOURCE_ENUM).contains(weight.path("source").asText());
            assertThat(weight.path("confidence").isNull() || weight.path("confidence").isNumber()).isTrue();
            assertThat(weight.path("sampleSize").isNull() || weight.path("sampleSize").isIntegralNumber())
                    .isTrue();
            assertThat(weight.path("evidence").isTextual())
                    .as("evidence 必须是字符串，不得是对象/数组").isTrue();
        }

        // 字段名一律 camelCase：响应体内不出现 snake_case 键
        assertThat(allFieldNames(body)).noneMatch(name -> name.contains("_"));
    }

    @Test
    @DisplayName("6.2 GET：只有 minorFlag（boolean）+ ageBand（string/null），与附录 required 两项一致")
    void getMatchesContractForMinorProfile() throws Exception {
        MvcResult result = mvc.perform(internal(get("/profile/internal/profile"))
                        .param("accountId", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(fieldNames(data)).as("GET 附录 required 只有两项")
                .containsExactlyInAnyOrder("minorFlag", "ageBand");
        assertThat(data.path("minorFlag").isBoolean()).isTrue();
        assertThat(data.path("ageBand").isNull() || data.path("ageBand").isTextual()).isTrue();
        assertThat(allFieldNames(data)).noneMatch(name -> name.contains("_"));
    }

    @Test
    @DisplayName("6.2 空画像：200 + 四项齐全 + weights 为空数组（不是 null、不是 4xx/5xx）")
    void emptyProfileKeepsContractShape() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"20260825999\"}"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(fieldNames(data)).isEqualTo(POST_DATA_FIELDS);
        assertThat(data.path("weights").isArray()).isTrue();
        assertThat(data.path("weights").isNull()).isFalse();
        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("6.2 标签维度不是字符串：该维度被丢弃，weights 为空数组，evidence 不会变成对象")
    void nonStringTagDimensionIsDropped() throws Exception {
        // 「name」是对象（脏数据）：不能把它序列化进 evidence，也不能造出一条权重
        store.seedProfile(profileOf("[{\"name\":{\"x\":1},\"source\":\"BEHAVIOR\"}]"));

        JsonNode data = readPost();

        assertThat(data.path("weights")).isEmpty();
        assertThat(data.path("personalized").asBoolean()).isFalse();
        assertThat(allFieldNames(data)).noneMatch(name -> name.contains("_"));
    }

    // ------------------------------------------------------------------ 夹具

    private JsonNode readPost() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/profile"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return json(result).path("data");
    }

    private static MockMvc mvcOf(InMemoryProfileStateDao dao) {
        return MockMvcBuilders.standaloneSetup(
                        new InternalProfileController(new ProfileInternalService(dao), null))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder builder) {
        return builder.header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static Profile profileOf(String tags) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags(tags);
        profile.setAuthStatus("ENABLED");
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    /** 一层对象的字段名集合（顺序不敏感）。 */
    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new LinkedHashSet<>();
        Iterator<String> iterator = node.fieldNames();
        iterator.forEachRemaining(names::add);
        return names;
    }

    /** 递归收集所有字段名（查出响应里任何 snake_case 键）。 */
    private static List<String> allFieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        collectFieldNames(node, names);
        return names;
    }

    private static void collectFieldNames(JsonNode node, List<String> names) {
        if (node == null) {
            return;
        }
        if (node.isObject()) {
            Iterator<String> iterator = node.fieldNames();
            while (iterator.hasNext()) {
                String name = iterator.next();
                names.add(name);
                collectFieldNames(node.get(name), names);
            }
            return;
        }
        if (node.isArray()) {
            for (JsonNode item : node) {
                collectFieldNames(item, names);
            }
        }
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}