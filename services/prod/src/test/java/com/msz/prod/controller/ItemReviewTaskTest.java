package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.ReadFixture;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 4.2 验收：{@code GET /prod/items/review}。
 *
 * <p>覆盖只返回 {@code REVIEWING}、按 {@code createdAt} 升序、分页归一与越界空页（{@code total} 仍为全量）、
 * 非审核角色/缺角色/供应商账号 {@code 403 + 2002}、缺 {@code X-User-Id} {@code 401 + 2001}，以及
 * {@code /review} 字面量路由不落到 {@code /{itemId}} 详情处理（design D11）。</p>
 */
class ItemReviewTaskTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String OPERATOR_ACCOUNT = "400001";

    private static final String OPERATOR_ROLE = "OPERATOR";

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.bindings.bind(400002L, "s_bound", "ACTIVE")
                .bind(400003L, "s_disabled", "DISABLED");
        fixture.items
                .add(9001L, "s_1", "农资", "较晚提交种子", "128.00", "袋", "REVIEWING",
                        "2026-09-03T10:00:00Z")
                .add(9002L, "s_1", "农资", "最早提交种子", "99.5", "袋", "REVIEWING",
                        "2026-09-01T10:00:00Z")
                .add(9003L, "s_1", "农资", "在售商品", "10.00", "袋", "LISTED",
                        "2026-09-01T09:00:00Z")
                .add(9004L, "s_1", "农资", "草稿商品", "11.00", "袋", "DRAFT",
                        "2026-09-01T11:00:00Z")
                .add(9005L, "s_1", "农资", "已下架商品", "12.00", "袋", "DELISTED",
                        "2026-09-01T12:00:00Z")
                .add(9006L, "s_1", "农资", "强制下架商品", "13.00", "袋", "FORCE_DELISTED",
                        "2026-09-01T13:00:00Z")
                .add(9007L, "s_2", "食材", "中间提交鸡蛋", "9.50", "盒", "REVIEWING",
                        "2026-09-02T10:00:00Z");
        ItemReadController controller = new ItemReadController(
                fixture.marketSearch(), fixture.myItem(), fixture.itemDetail(), fixture.itemReviewTasks());
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("只返回 REVIEWING（不泄露 LISTED/DRAFT/DELISTED/FORCE_DELISTED），createdAt 升序，字段齐全")
    void onlyReviewingItemsInCreatedAtOrder() throws Exception {
        JsonNode body = getJson("/prod/items/review", OPERATOR_ACCOUNT, OPERATOR_ROLE);

        assertThat(body.path("code").asInt()).isZero();
        assertThat(ids(body)).containsExactly("item_9002", "item_9007", "item_9001");
        assertThat(body.at("/data/total").asLong()).isEqualTo(3);
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(20);

        JsonNode first = body.at("/data/list/0");
        assertThat(first.path("itemId").asText()).isEqualTo("item_9002");
        assertThat(first.path("name").asText()).isEqualTo("最早提交种子");
        assertThat(first.path("category").asText()).isEqualTo("农资");
        assertThat(first.path("price").asText()).as("价格以两位小数契约字符串输出").isEqualTo("99.50");
        assertThat(first.path("unit").asText()).isEqualTo("袋");
        assertThat(first.path("createdAt").asText()).isEqualTo("2026-09-01T10:00:00Z");
        assertThat(first.size()).as("只含契约 ItemReviewTaskItem 六个字段").isEqualTo(6);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("分页：第 2 页 / 越界空页 total 仍为全量 / pageSize 夹紧到 100 / 缺省与非法值归一")
    void paginationWindowsAndBounds() throws Exception {
        JsonNode second = getJson("/prod/items/review?page=2&pageSize=2",
                OPERATOR_ACCOUNT, OPERATOR_ROLE);
        assertThat(ids(second)).containsExactly("item_9001");
        assertThat(second.at("/data/total").asLong()).isEqualTo(3);
        assertThat(second.at("/data/page").asInt()).isEqualTo(2);
        assertThat(second.at("/data/pageSize").asInt()).isEqualTo(2);

        JsonNode beyond = getJson("/prod/items/review?page=99&pageSize=2",
                OPERATOR_ACCOUNT, OPERATOR_ROLE);
        assertThat(beyond.at("/data/list")).isEmpty();
        assertThat(beyond.at("/data/total").asLong()).isEqualTo(3);
        assertThat(beyond.at("/data/page").asInt()).isEqualTo(99);

        JsonNode clamped = getJson("/prod/items/review?page=0&pageSize=101",
                OPERATOR_ACCOUNT, OPERATOR_ROLE);
        assertThat(clamped.at("/data/page").asInt()).isEqualTo(1);
        assertThat(clamped.at("/data/pageSize").asInt()).isEqualTo(100);

        JsonNode defaults = getJson("/prod/items/review?page=-3&pageSize=0",
                OPERATOR_ACCOUNT, OPERATOR_ROLE);
        assertThat(defaults.at("/data/page").asInt()).isEqualTo(1);
        assertThat(defaults.at("/data/pageSize").asInt()).isEqualTo(20);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("非审核角色：缺角色 / CONSUMER / 空白 → 403 + 2002")
    void nonReviewerRolesAreForbidden() throws Exception {
        mvc.perform(get("/prod/items/review").header("X-User-Id", OPERATOR_ACCOUNT))
                .andExpect(status().isForbidden())
                .andExpect(result -> assertThat(code(result)).isEqualTo(2002));

        for (String role : List.of("CONSUMER", "SUPPLIER", " ", "ADMIN")) {
            mvc.perform(get("/prod/items/review")
                            .header("X-User-Id", OPERATOR_ACCOUNT)
                            .header("X-User-Role", role))
                    .andExpect(status().isForbidden())
                    .andExpect(result -> assertThat(code(result)).isEqualTo(2002));
        }
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("审核角色大小写与空白归一：OPERATOR / REGULATOR（含小写）可读")
    void reviewerRolesAreAccepted() throws Exception {
        JsonNode operator = getJson("/prod/items/review?pageSize=1",
                OPERATOR_ACCOUNT, " operator ");
        assertThat(ids(operator)).containsExactly("item_9002");

        JsonNode regulator = getJson("/prod/items/review?pageSize=1",
                "400004", "REGULATOR");
        assertThat(ids(regulator)).containsExactly("item_9002");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("ACTIVE 绑定的供应商账号即使携带合法角色 → 403 + 2002；仅 DISABLED 绑定视同未绑定不阻断")
    void supplierAccountWithReviewerRoleIsForbidden() throws Exception {
        mvc.perform(get("/prod/items/review")
                        .header("X-User-Id", "400002")
                        .header("X-User-Role", OPERATOR_ROLE))
                .andExpect(status().isForbidden())
                .andExpect(result -> assertThat(code(result)).isEqualTo(2002));

        // 归属解析口径：DISABLED 视同未绑定（不是「供应商账号」），合法平台角色可读。
        JsonNode allowed = getJson("/prod/items/review?pageSize=1", "400003", OPERATOR_ROLE);
        assertThat(ids(allowed)).containsExactly("item_9002");
    }

    @Test
    @DisplayName("缺 X-User-Id → 401 + 2001（即使携带审核角色）")
    void missingAccountHeaderIsUnauthorized() throws Exception {
        mvc.perform(get("/prod/items/review").header("X-User-Role", OPERATOR_ROLE))
                .andExpect(status().isUnauthorized())
                .andExpect(result -> assertThat(code(result)).isEqualTo(2001));
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("D11：GET /prod/items/review 命中字面量列表路由，不落到 /{itemId} 详情（空队列 200 空列表，非 404/3006）")
    void reviewPathDoesNotFallIntoItemDetail() throws Exception {
        ReadFixture empty = new ReadFixture();
        MockMvc emptyMvc = MockMvcBuilders.standaloneSetup(new ItemReadController(
                        empty.marketSearch(), empty.myItem(), empty.itemDetail(), empty.itemReviewTasks()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        MvcResult result = emptyMvc.perform(get("/prod/items/review")
                        .header("X-User-Id", OPERATOR_ACCOUNT)
                        .header("X-User-Role", OPERATOR_ROLE))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/list")).isEmpty();
        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.has("data.item")).isFalse();
    }

    private JsonNode getJson(String path, String account, String role) throws Exception {
        MvcResult result = mvc.perform(get(path)
                        .header("X-User-Id", account)
                        .header("X-User-Role", role))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static int code(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("code").asInt();
    }

    private static List<String> ids(JsonNode body) {
        List<String> values = new ArrayList<>();
        body.at("/data/list").forEach(row -> values.add(row.path("itemId").asText()));
        return values;
    }
}
