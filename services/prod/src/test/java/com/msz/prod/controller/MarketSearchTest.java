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
 * 任务 6.2 验收（选品广场）：{@code GET /prod/items} 的分类筛选、价格 {@code decimal(18,2)}
 * 比较与字符串输出、分页夹紧、排序白名单与注入拦截。
 *
 * <p>覆盖 {@code UT-D01}（分类筛选）、{@code UT-D03}（价格比较/排序/输出 string）、
 * {@code UT-D04}（pageSize 0/101/超深页夹紧）、{@code SEC-06}（排序参数白名单 + 注入 payload
 * 不被回显）。测试用 {@code MockMvc} 走真实 DispatcherServlet 的序列化与异常解析，
 * 数据来自 {@code FakeItemMapper} + {@code FakeCreditReadPort}，不连真库/CRED。</p>
 */
class MarketSearchTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.credit.withProfile("s_1", 92.0d)
                .withProfile("s_2", 70.0d)
                .withProfile("s_4", 88.0d);
        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子（50kg/袋）", "128.00", "袋", "LISTED",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "复合肥", "135.00", "袋", "LISTED",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_2", "食材", "土鸡蛋", "9.50", "盒", "LISTED",
                        "2026-09-03T10:00:00Z")
                .add(9004L, "s_3", "农资", "地膜", "10.00", "卷", "LISTED",
                        "2026-09-04T10:00:00Z")
                .add(9005L, "s_4", "农资", "良种玉米", "88.88", "袋", "LISTED",
                        "2026-09-05T10:00:00Z")
                .add(9006L, "s_1", "农资", "待审核商品", "1.00", "袋", "REVIEWING",
                        "2026-09-06T10:00:00Z")
                .details(9001L, "b_20260901001", "50kg/袋", "[\"oss://seed.jpg\"]",
                        "[\"oss://report.pdf\"]");

        ItemReadController controller = new ItemReadController(
                fixture.marketSearch(), fixture.myItem(), fixture.itemDetail());
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("UT-D01 分类筛选：只返回 LISTED 且品类精确匹配的行")
    void categoryFilterOnlyReturnsListedRowsOfThatCategory() throws Exception {
        JsonNode body = getJson("/prod/items?category=农资");

        assertThat(ids(body)).containsExactly("item_9005", "item_9004", "item_9002", "item_9001");
        assertThat(body.at("/data/total").asLong()).isEqualTo(4L);
        assertThat(body.at("/data/list/0/traceComplete").asBoolean()).isFalse();
        assertThat(body.at("/data/list/0/price").isTextual())
                .as("价格必须输出为字符串小数").isTrue();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-D03 价格按 decimal(18,2) 比较，不按字符串字典序；输出两位小数")
    void priceFilterComparesDecimalsAndPrintsDecimalStrings() throws Exception {
        JsonNode body = getJson("/prod/items?priceMin=10&priceMax=130&sortBy=PRICE&sortOrder=ASC");

        assertThat(ids(body)).containsExactly("item_9004", "item_9005", "item_9001");
        List<String> prices = new ArrayList<>();
        body.at("/data/list").forEach(row -> prices.add(row.path("price").asText()));
        assertThat(prices)
                .as("9.50 被 priceMin=10 排除（字典序会误留）；输出仍为两位小数字符串")
                .containsExactly("10.00", "88.88", "128.00");
        assertThat(body.at("/data/total").asLong()).isEqualTo(3L);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-D04 分页夹紧：pageSize=101→100、page=0→1、超深页返回空列表但 total 不变")
    void paginationIsClampedToPlatformLimits() throws Exception {
        JsonNode huge = getJson("/prod/items?pageSize=101");
        assertThat(huge.at("/data/pageSize").asInt()).isEqualTo(100);
        assertThat(huge.at("/data/page").asInt()).isEqualTo(1);

        JsonNode zeroPage = getJson("/prod/items?page=0&pageSize=2");
        assertThat(zeroPage.at("/data/page").asInt()).isEqualTo(1);

        JsonNode deep = getJson("/prod/items?page=99&pageSize=2");
        assertThat(deep.at("/data/list").isArray()).isTrue();
        assertThat(deep.at("/data/list")).isEmpty();
        assertThat(deep.at("/data/total").asLong()).isEqualTo(5L);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-D02 辅助：缺省排序按创建时间新→旧，非竞价")
    void defaultSortIsNewestFirst() throws Exception {
        JsonNode body = getJson("/prod/items");

        assertThat(ids(body)).containsExactly("item_9005", "item_9004", "item_9003", "item_9002", "item_9001");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("creditMin 按 CRED 信用分过滤；无信用记录按 0 处理不阻断列表")
    void creditMinFiltersByCreditScore() throws Exception {
        JsonNode body = getJson("/prod/items?creditMin=80");

        assertThat(ids(body)).containsExactlyInAnyOrder("item_9001", "item_9002", "item_9005");
        assertThat(body.at("/data/total").asLong()).isEqualTo(3L);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("traceFull=true 按契约「仅溯源完整」返回空页（traceComplete 恒 false），不硬凑")
    void traceFullReturnsEmptyPage() throws Exception {
        JsonNode body = getJson("/prod/items?traceFull=true");

        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.at("/data/list")).isEmpty();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("SEC-06 排序白名单：注入 payload 直接 1003/400，不拼进任何 SQL")
    void sortByInjectionIsRejectedByWhitelist() throws Exception {
        MvcResult result = mvc.perform(get("/prod/items")
                        .param("sortBy", "PRICE; DROP TABLE item"))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(1003);
        assertThat(body.path("data").isNull()).isTrue();
        assertThat(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .doesNotContain("DROP TABLE", "SQL");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("SEC-06 关键词注入：payload 不匹配任何商品、不被回显")
    void keywordInjectionIsTreatedAsPlainText() throws Exception {
        JsonNode body = getJson("/prod/items?keyword=%27%20OR%20%271%27%3D%271");

        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.at("/data/list")).isEmpty();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("价格不是合法小数 → 1002/400；区间倒置 → 1003/400")
    void invalidPriceParametersAreRejected() throws Exception {
        mvc.perform(get("/prod/items").param("priceMin", "abc"))
                .andExpect(status().isBadRequest())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(1002));

        mvc.perform(get("/prod/items").param("priceMin", "20").param("priceMax", "10"))
                .andExpect(status().isBadRequest())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(1003));
        fixture.assertAiUntouched();
    }

    private JsonNode getJson(String path) throws Exception {
        MvcResult result = mvc.perform(get(path))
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