package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.ReadFixture;
import com.msz.prod.support.RecommendFixture;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 9.3 验收：推荐卡片流的排序与形状。
 *
 * <p>断言三件事：</p>
 * <ol>
 *   <li><b>形状复用</b>：{@code MarketPage} / {@code MarketItemView}，字段白名单逐字相等，
 *       没有推荐位 / {@code position} / 画像理由等契约外字段（P-12 由 mock 切真实数据后页面结构不变）；</li>
 *   <li><b>非竞价、信用加权</b>：价格更高的行不会因为价格而排前面（P-01），也不做行为画像个性化
 *       （R-07：换一个登录主体，同一版本结果不变）；</li>
 *   <li><b>数据不足仍合法</b>：没有候选行时返回 {@code list=[]} 的合法分页 200，不 500。</li>
 * </ol>
 *
 * <p><b>两套装配，各证一件事，不得互相替代</b>（design D3）：</p>
 * <ul>
 *   <li><b>【规则组】</b>{@code mvc} / {@code pricedMvc} 由 {@code controllerAssumingCredit()} 装配
 *       （端口级替身，<b>假设</b>权威映射已定档）：证明响应<b>形状</b>、字段白名单、排序定稿、
 *       无个性化这些<b>规则</b>——它们必须与信用分是否可得无关地成立；</li>
 *   <li><b>【无信用分口径】</b>{@code productionMvc} 由 {@code controller()} 装配（生产链路，带主体号
 *       解析装饰器）：证明 {@code s_} 号解析不出主体号时，接口仍 200 + 合法空页，且<b>零 CRED 请求</b>。
 *       用规则组替身去断言这一条等于把要证明的事预设成假的。</li>
 * </ul>
 */
class RecommendShapeTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    /** 契约 {@code MarketItem} 的字段集合（顺序即视图 record 的组件顺序）。 */
    private static final Set<String> MARKET_ITEM_FIELDS = Set.of(
            "itemId", "name", "category", "price", "unit", "supplierName",
            "creditScore", "traceComplete", "imageKeys");

    private RecommendFixture fixture;

    /** 规则组：假设权威映射已定档的装配（端口级替身）。 */
    private MockMvc mvc;

    /** fail-closed 组：与生产同构的装配（带主体号解析装饰器）。 */
    private MockMvc productionMvc;

    @BeforeEach
    void setUp() {
        fixture = new RecommendFixture();
        fixture.credit.withProfile("s_1", 92.0d).withProfile("s_2", 70.0d);
        fixture.items
                .add(9201L, "s_1", "农资", "小麦种子（50kg/袋）", "128.00", "袋", "LISTED",
                        "2026-11-20T10:00:00Z")
                .add(9202L, "s_2", "食材", "土鸡蛋", "9.50", "盒", "LISTED",
                        "2026-11-21T10:00:00Z");
        fixture.items.details(9201L, "b_20261120001", "50kg/袋", "[\"oss://seed.jpg\"]", "[]");
        fixture.items.details(9202L, "b_20261121001", "30 枚/盒", "[\"oss://egg.jpg\"]", "[]");

        ReadFixture read = new ReadFixture();
        mvc = MockMvcBuilders.standaloneSetup(
                        fixture.controllerAssumingCredit(),
                        new ItemReadController(read.marketSearch(), read.myItem(), read.itemDetail(),
                                read.itemReviewTasks()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        productionMvc = MockMvcBuilders.standaloneSetup(
                        fixture.controller(),
                        new ItemReadController(read.marketSearch(), read.myItem(), read.itemDetail(),
                                read.itemReviewTasks()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("【规则组】9.3 形状：MarketPage + MarketItem 字段白名单，无契约外字段")
    void shapeIsMarketPageWithMarketItemFieldsOnly() throws Exception {
        JsonNode body = getJson("/prod/items/recommended");

        assertThat(fieldNames(body)).as("Envelope 五个键")
                .containsExactlyInAnyOrder("code", "message", "data", "traceId", "timestamp");
        assertThat(body.path("code").asInt()).isZero();
        assertThat(fieldNames(body.path("data"))).as("PageResult 四个键")
                .containsExactlyInAnyOrder("list", "total", "page", "pageSize");
        assertThat(body.at("/data/total").asLong()).isEqualTo(2L);

        JsonNode first = body.at("/data/list/0");
        assertThat(fieldNames(first)).as("MarketItem 字段逐字相等，不得多出 position/推荐位等契约外字段")
                .isEqualTo(MARKET_ITEM_FIELDS);
        assertThat(first.path("itemId").asText()).isEqualTo("item_9201");
        assertThat(first.path("price").isTextual()).as("价格输出为字符串小数").isTrue();
        assertThat(first.path("price").asText()).isEqualTo("128.00");
        assertThat(first.path("creditScore").asDouble()).isEqualTo(92.0d);
        assertThat(first.path("traceComplete").isBoolean()).isTrue();
        assertThat(first.path("traceComplete").asBoolean())
                .as("C-09 裁剪后 traceComplete 恒 false，如实输出").isFalse();
        assertThat(first.path("supplierName").asText()).startsWith("供应商***");
    }

    @Test
    @DisplayName("【无信用分口径】供应商号无权威主体号：推荐页 200 + 合法空页，creditScore 不得冒充分数，"
            + "且零 CRED 请求（P-66）")
    void productionChainReturnsEmptyPageWithoutFabricatingScores() throws Exception {
        MvcResult result = productionMvc.perform(get("/prod/items/recommended")).andReturn();

        assertThat(result.getResponse().getStatus())
                .as("无信用分只降级，MUST NOT 折成 504 / 5002").isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/list"))
                .as("所有供应商「无信用分」→ 无候选行；MUST NOT 用账户号加前缀换分数来凑满首页")
                .isEmpty();
        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.at("/data/list/0/creditScore").isMissingNode())
                .as("没有任何行，也就没有任何 creditScore 字段——不用 0 分冒充「有分」")
                .isTrue();
        assertThat(fieldNames(body.path("data")))
                .as("空页同样是契约形状（list/total/page/pageSize），不降级成契约外结构")
                .containsExactlyInAnyOrder("list", "total", "page", "pageSize");

        JsonNode second = JSON.readTree(productionMvc.perform(get("/prod/items/recommended"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(second.at("/data/list")).as("命中已写入的空快照：结果稳定，不因重复请求变样").isEmpty();
        assertThat(fixture.credit.profileReads())
                .as("解析不出主体号 → MUST NOT 发 CRED 请求；若实现退回「透传/拼接 s_ 号」，这里会大于 0")
                .isZero();
    }

    @Test
    @DisplayName("9.3 数据不足：没有候选行时返回可渲染的合法 MarketPage（200），不 500")
    void emptyDataStillReturnsRenderablePage() throws Exception {
        RecommendFixture empty = new RecommendFixture();
        MockMvc emptyMvc = MockMvcBuilders.standaloneSetup(empty.controller())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        MvcResult result = emptyMvc.perform(get("/prod/items/recommended")).andReturn();

        assertThat(result.getResponse().getStatus()).as("空数据必须 200，不 500").isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/list").size()).isZero();
        assertThat(body.at("/data/total").asLong()).isZero();
        assertThat(body.at("/data/page").asInt()).isEqualTo(1);
        assertThat(body.at("/data/pageSize").asInt()).isEqualTo(20);
        assertThat(fieldNames(body.path("data")))
                .as("空数据也不能降级成契约外结构")
                .containsExactlyInAnyOrder("list", "total", "page", "pageSize");
    }

    @Test
    @DisplayName("【规则组】9.3 非竞价、信用加权：92 分的便宜货排在 70 分的贵货之前（价格不参与权重）")
    void creditWeightedOrderDoesNotUsePrice() throws Exception {
        RecommendFixture priced = new RecommendFixture();
        priced.credit.withProfile("s_cheap", 92.0d).withProfile("s_expensive", 70.0d);
        priced.items
                .add(9301L, "s_cheap", "农资", "便宜但高信用", "1.00", "袋", "LISTED",
                        "2026-11-20T10:00:00Z")
                .add(9302L, "s_expensive", "农资", "昂贵但低信用", "9999.00", "袋", "LISTED",
                        "2026-11-21T10:00:00Z");
        MockMvc pricedMvc = MockMvcBuilders.standaloneSetup(priced.controllerAssumingCredit())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        MvcResult result = pricedMvc.perform(get("/prod/items/recommended")).andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(ids(body)).as("P-01：价格不参与排序权重，只按信用分降序")
                .containsExactly("item_9301", "item_9302");
    }

    @Test
    @DisplayName("【规则组】9.3 R-07：不做行为画像——换登录主体/重复请求，同一版本结果逐字不变")
    void resultDoesNotDependOnBehaviourProfile() throws Exception {
        MvcResult first = mvc.perform(get("/prod/items/recommended").header("X-User-Id", "20260825001"))
                .andReturn();
        MvcResult second = mvc.perform(get("/prod/items/recommended").header("X-User-Id", "20269999999"))
                .andReturn();

        String firstBody = first.getResponse().getContentAsString(StandardCharsets.UTF_8);
        String secondBody = second.getResponse().getContentAsString(StandardCharsets.UTF_8);

        assertThat(ids(JSON.readTree(secondBody))).isEqualTo(ids(JSON.readTree(firstBody)));
        assertThat(secondBody.replaceAll("\"timestamp\":\"[^\"]+\"", "\"timestamp\":\"\""))
                .as("同一版本 + 同一参数：除时间戳外响应逐字一致（无个性化排序）")
                .isEqualTo(firstBody.replaceAll("\"timestamp\":\"[^\"]+\"", "\"timestamp\":\"\""));
    }

    @Test
    @DisplayName("【规则组】9.3 路径不被 /prod/items/{itemId} 吞掉：字面量映射优先")
    void recommendedPathIsNotShadowedByItemDetailPath() throws Exception {
        MvcResult result = mvc.perform(get("/prod/items/recommended")).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.at("/data/list").size()).isEqualTo(2);
        assertThat(mvc.perform(get("/prod/items/item_9201")).andReturn().getResponse().getStatus())
                .as("商品详情路径仍走详情接口（404 + 3006，因为详情夹具为空）").isEqualTo(404);
    }

    @Test
    @DisplayName("【规则组】9.3 traceId 只读取不透传新值")
    void envelopeEchoesInboundTraceId() throws Exception {
        MvcResult result = mvc.perform(get("/prod/items/recommended").header("X-Request-Id", "trace-rec-1"))
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("traceId").asText()).isEqualTo("trace-rec-1");

        MvcResult anonymous = mvc.perform(get("/prod/items/recommended")).andReturn();
        assertThat(JSON.readTree(anonymous.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("traceId").asText()).isEmpty();
    }

    private JsonNode getJson(String path) throws Exception {
        MvcResult result = mvc.perform(get(path)).andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> ids(JsonNode body) {
        List<String> ids = new ArrayList<>();
        body.at("/data/list").forEach(item -> ids.add(item.path("itemId").asText()));
        return ids;
    }

    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new HashSet<>();
        Iterator<String> iterator = node.fieldNames();
        iterator.forEachRemaining(names::add);
        return names;
    }
}
