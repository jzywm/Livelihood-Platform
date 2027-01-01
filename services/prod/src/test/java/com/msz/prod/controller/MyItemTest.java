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
 * 任务 6.2 验收（我的商品）：{@code GET /prod/items/mine} 经 {@code supplier_binding} 解析本人
 * {@code supplier_id}、状态五值筛选、伪造他人 {@code supplierId} 返回 403 + 2002。
 *
 * <p>覆盖 {@code UT-A11}（只返回本人供应商商品、篡改归属 → 2002）与 {@code UT-D02}
 * （本人 + 状态筛选命中 {@code idx_supplier_status} 的语义）。测试用 {@code MockMvc} +
 * {@code FakeSupplierBindingMapper} + {@code FakeItemMapper}，不连真库。</p>
 */
class MyItemTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String ACCOUNT = "100001";

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.bindings.bind(100001L, "s_1", "ACTIVE")
                .bind(100002L, "s_2", "ACTIVE")
                .bind(100004L, "s_4", "DISABLED");
        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "草稿商品", "1.00", "袋", "DRAFT",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_2", "食材", "他人商品", "9.50", "盒", "LISTED",
                        "2026-09-03T10:00:00Z");

        ItemReadController controller = new ItemReadController(
                fixture.marketSearch(), fixture.myItem(), fixture.itemDetail(), fixture.itemReviewTasks());
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("UT-A11 只返回本人供应商商品，他人商品零返回")
    void mineOnlyReturnsOwnSupplierItems() throws Exception {
        JsonNode body = getJson("/prod/items/mine", ACCOUNT);

        assertThat(ids(body)).containsExactlyInAnyOrder("item_9001", "item_9002");
        assertThat(ids(body)).doesNotContain("item_9003");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-D02 状态筛选：五个合法值之一命中本人该状态商品")
    void statusFilterNarrowsOwnItems() throws Exception {
        JsonNode body = getJson("/prod/items/mine?status=DRAFT", ACCOUNT);

        assertThat(ids(body)).containsExactly("item_9002");
        assertThat(body.at("/data/list/0/status").asText()).isEqualTo("DRAFT");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-A11 伪造他人 supplierId → 403 + 2002，且不返回他人商品")
    void forgedSupplierIdIsForbidden() throws Exception {
        MvcResult result = mvc.perform(get("/prod/items/mine")
                        .param("supplierId", "s_2")
                        .header("X-User-Id", ACCOUNT))
                .andExpect(status().isForbidden())
                .andReturn();

        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(2002);
        assertThat(body.path("data").isNull()).isTrue();
        assertThat(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .as("拒绝响应不泄露他人商品").doesNotContain("他人商品", "item_9003");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("无绑定 / DISABLED 绑定 → 403 + 2002")
    void unboundAccountIsForbidden() throws Exception {
        mvc.perform(get("/prod/items/mine").header("X-User-Id", "100003"))
                .andExpect(status().isForbidden())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(2002));

        mvc.perform(get("/prod/items/mine").header("X-User-Id", "100004"))
                .andExpect(status().isForbidden());
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("status 不在五值枚举内 → 1003/400（不静默忽略）")
    void invalidStatusIsRejected() throws Exception {
        mvc.perform(get("/prod/items/mine").param("status", "PAUSED").header("X-User-Id", ACCOUNT))
                .andExpect(status().isBadRequest())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(1003));
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("pageSize 夹紧到 100、page 缺省 1")
    void paginationIsClamped() throws Exception {
        JsonNode body = getJson("/prod/items/mine?pageSize=101&page=0", ACCOUNT);

        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(100);
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("缺 X-User-Id → 401 + 2001（登录态由网关注入）")
    void missingAccountHeaderIsUnauthorized() throws Exception {
        mvc.perform(get("/prod/items/mine"))
                .andExpect(status().isUnauthorized())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(2001));
    }

    private JsonNode getJson(String path, String account) throws Exception {
        MvcResult result = mvc.perform(get(path).header("X-User-Id", account))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> ids(JsonNode body) {
        List<String> values = new ArrayList<>();
        body.at("/data/list").forEach(row -> values.add(row.path("itemId").asText()));
        return values;
    }
}
