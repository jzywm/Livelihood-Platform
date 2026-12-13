package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.ReadFixture;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * P-52 / P-53 验收：{@code GET /prod/items/{itemId}/skus} 与
 * {@code GET /prod/items/{itemId}/reviews}。
 *
 * <p><b>P-52</b>：契约字段齐备（{@code skuId} / {@code spec} / {@code price} / {@code stock} /
 * {@code available}），{@code available} 由服务端按 {@code stock > 0} 派生，价格是 string 小数，
 * 不分页全量返回；商品不存在 {@code 404 + 3006}。</p>
 *
 * <p><b>P-53</b>：TRADE 有评价时直传可读；读失败按「取不到就是没有」降级为
 * {@code reviewCount=0} 的合法空聚合（{@code positiveRate} 缺省、{@code items=[]}），
 * 不整体 5xx；未装配 TRADE 端口（stub profile）同样降级；商品不存在仍 {@code 404 + 3006}。</p>
 */
class ItemAggregateReadTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.items.add(9001L, "s_1", "农资", "小麦种子（50kg/袋）", "128.00", "袋", "LISTED",
                "2026-09-01T10:00:00Z");
        fixture.skus
                .add(7001L, 9001L, "50kg/袋", "128.00", 120)
                .add(7002L, 9001L, "10kg/袋", "30.00", 0);
        mvc = MockMvcBuilders.standaloneSetup(
                        new ItemAggregateReadController(fixture.itemSku(), fixture.itemReview()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("P-52 规格列表：契约字段齐备、available 由 stock>0 派生、价格 string 小数、不分页")
    void skusExposeContractFields() throws Exception {
        JsonNode body = getJson("/prod/items/item_9001/skus", 200);

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/itemId").asText()).isEqualTo("item_9001");
        JsonNode skus = body.at("/data/skus");
        assertThat(skus).hasSize(2);

        JsonNode first = skus.get(0);
        assertThat(first.path("skuId").asText()).isEqualTo("sku_7002");
        assertThat(first.path("spec").asText()).isEqualTo("10kg/袋");
        assertThat(first.path("price").asText()).as("价格必须是 string 小数").isEqualTo("30.00");
        assertThat(first.path("stock").asInt()).isZero();
        assertThat(first.path("available").asBoolean())
                .as("available = stock > 0，由服务端派生").isFalse();

        JsonNode second = skus.get(1);
        assertThat(second.path("skuId").asText()).isEqualTo("sku_7001");
        assertThat(second.path("price").asText()).isEqualTo("128.00");
        assertThat(second.path("stock").asInt()).isEqualTo(120);
        assertThat(second.path("available").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("P-52 商品存在但无规格行：返回 skus=[] 的合法列表，不臆造 SKU")
    void skusReturnEmptyListWhenItemHasNoSkuRows() throws Exception {
        fixture.items.add(9002L, "s_1", "农资", "无规格商品", "10.00", "袋", "LISTED",
                "2026-09-02T10:00:00Z");

        JsonNode body = getJson("/prod/items/item_9002/skus", 200);

        assertThat(body.at("/data/itemId").asText()).isEqualTo("item_9002");
        assertThat(body.at("/data/skus")).isEmpty();
    }

    @Test
    @DisplayName("P-52 商品不存在 → 404 + 3006")
    void skusMissingItemIsNotFound() throws Exception {
        assertNotFound("/prod/items/item_9999/skus");
    }

    @Test
    @DisplayName("P-53 TRADE 有评价：直传聚合（reviewCount/positiveRate/分页/条目字段齐备）")
    void reviewsPassThroughTradeAggregate() throws Exception {
        fixture.itemReviews.returnsSingleReview("item_9001");

        JsonNode body = getJson("/prod/items/item_9001/reviews?page=1&pageSize=20", 200);

        assertThat(body.at("/data/itemId").asText()).isEqualTo("item_9001");
        assertThat(body.at("/data/reviewCount").asInt()).isEqualTo(1);
        assertThat(body.at("/data/positiveRate").asText()).isEqualTo("1.0000");
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(20);
        assertThat(body.at("/data/total").asLong()).isEqualTo(1L);
        JsonNode item = body.at("/data/items/0");
        assertThat(item.path("reviewId").asText()).isEqualTo("rv_1");
        assertThat(item.path("orderId").asText()).isEqualTo("O-1");
        assertThat(item.path("rating").asInt()).isEqualTo(5);
        assertThat(item.path("content").asText()).isEqualTo("到货快");
        assertThat(item.path("buyerNameMasked").asText()).as("买家名由 TRADE 脱敏").isEqualTo("李**");
        assertThat(item.path("createdAt").asText()).isEqualTo("2026-09-05T10:00:00Z");
    }

    @Test
    @DisplayName("P-53 TRADE 读失败：200 + reviewCount=0 合法空聚合（positiveRate 缺省、items=[]）")
    void reviewsDegradeToEmptyWhenTradeFails() throws Exception {
        fixture.itemReviews.failWith(new IllegalStateException("TRADE 401（测试替身）"));

        JsonNode body = getJson("/prod/items/item_9001/reviews", 200);

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/itemId").asText()).isEqualTo("item_9001");
        assertThat(body.at("/data/reviewCount").asInt()).isZero();
        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(20);
        assertThat(body.at("/data/items")).isEmpty();
        assertThat(body.at("/data").has("positiveRate"))
                .as("读失败时好评率缺省，不伪造 0/1").isFalse();
    }

    @Test
    @DisplayName("P-53 未装配 TRADE 端口（stub profile）：降级空聚合，不装配失败")
    void reviewsDegradeToEmptyWhenPortAbsent() throws Exception {
        mvc = MockMvcBuilders.standaloneSetup(new ItemAggregateReadController(
                        fixture.itemSku(), fixture.itemReviewWithoutPort()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        JsonNode body = getJson("/prod/items/item_9001/reviews", 200);

        assertThat(body.at("/data/reviewCount").asInt()).isZero();
        assertThat(body.at("/data/items")).isEmpty();
    }

    @Test
    @DisplayName("P-53 商品不存在 → 404 + 3006（存在性以本域 item 表为准）")
    void reviewsMissingItemIsNotFound() throws Exception {
        assertNotFound("/prod/items/item_9999/reviews");
        assertNotFound("/prod/items/item_abc/reviews");
    }

    @Test
    @DisplayName("P-53 分页夹紧：page<1 → 1、pageSize>100 → 100")
    void reviewsClampPaging() throws Exception {
        fixture.itemReviews.echoPagingWithSingleReview("item_9001");

        JsonNode body = getJson("/prod/items/item_9001/reviews?page=0&pageSize=500", 200);

        assertThat(fixture.itemReviews.lastPage()).as("page<1 夹到 1").isEqualTo(1);
        assertThat(fixture.itemReviews.lastPageSize()).as("pageSize 上限 100").isEqualTo(100);
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(100);
    }

    private JsonNode getJson(String path, int expectedStatus) throws Exception {
        MvcResult result = mvc.perform(get(path))
                .andExpect(status().is(expectedStatus))
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private void assertNotFound(String path) throws Exception {
        JsonNode body = getJson(path, 404);
        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull()).isTrue();
    }
}