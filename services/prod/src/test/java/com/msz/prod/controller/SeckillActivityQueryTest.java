package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.SeckillFixture;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * 任务 11.2 验收：{@code GET /prod/seckill/activities} 与 {@code GET /prod/seckill/activities/{actId}}。
 *
 * <p>覆盖：{@code status} 缺省返回「进行中 + 预告」、进行中在前、同状态按 {@code startAt} 升序、
 * 列表元素为 {@code SeckillActivity}（内嵌 {@code item} 复用 {@code MarketItem}）、
 * 详情返回 {@code serverTime}/{@code soldRatio}/{@code purchaseLimit}/{@code myPurchasedQuantity}、
 * {@code ENDED} 可查、活动不存在 {@code 404 + 3006}、{@code status} 越界 {@code 400 + 1003}。</p>
 *
 * <p>数据来自 Mapper 假件与 {@code FakeSeckillRedisOps}，时刻由假时钟钉死；
 * 走真实 DispatcherServlet 的序列化与统一异常解析（不连真库/真 Redis）。</p>
 */
class SeckillActivityQueryTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final long ACCOUNT = 1001L;

    private SeckillFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture();
        fixture.items.add(SeckillFixture.ITEM_ID, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-01T10:00:00Z");
        fixture.credit.withProfile("s_1", 92.0d);
        fixture.activities
                .add("act_late_ongoing", "item_9001", "88.00", 3, "ONGOING",
                        "2026-11-11T00:10:00Z", "2026-11-11T04:00:00Z")
                .add("act_early_ongoing", "item_9001", "99.00", 2, "ONGOING",
                        "2026-11-11T00:00:00Z", "2026-11-11T02:00:00Z")
                .add("act_upcoming", "item_9001", "77.00", 1, "UPCOMING",
                        "2026-11-11T12:00:00Z", "2026-11-11T14:00:00Z")
                .add("act_ended", "item_9001", "66.00", 1, "ENDED",
                        "2026-11-10T20:00:00Z", "2026-11-10T22:00:00Z");
        fixture.skus
                .add(1L, "act_late_ongoing", "", 50, 5)
                .add(2L, "act_early_ongoing", "", 100, 10)
                .add(3L, "act_upcoming", "", 20, 0)
                .add(4L, "act_ended", "", 30, 30);
        mvc = fixture.mvc();
    }

    @Test
    @DisplayName("11.2 缺省列表 = 进行中 + 预告；进行中在前，同状态按 startAt 升序")
    void defaultListReturnsOngoingThenUpcomingOrderedByStartAt() throws Exception {
        JsonNode body = getJson("/prod/seckill/activities");

        assertThat(ids(body)).containsExactly("act_early_ongoing", "act_late_ongoing", "act_upcoming");
        assertThat(body.at("/data/total").asLong()).isEqualTo(3L);

        JsonNode first = body.at("/data/list/0");
        assertThat(first.path("status").asText()).isEqualTo("ONGOING");
        assertThat(first.path("seckillPrice").asText()).isEqualTo("99.00");
        assertThat(first.path("totalStock").asLong()).isEqualTo(100L);
        assertThat(first.path("remainingStock").asLong()).isEqualTo(90L);
        assertThat(first.path("soldRatio").asDouble()).isEqualTo(0.1d);
        assertThat(first.path("purchaseLimit").asInt()).isEqualTo(2);
        assertThat(first.path("startAt").asText()).isEqualTo("2026-11-11T00:00:00Z");
        assertThat(first.path("endAt").asText()).isEqualTo("2026-11-11T02:00:00Z");

        JsonNode item = first.path("item");
        assertThat(item.isObject()).as("列表元素是活动，item 字段内嵌 MarketItem").isTrue();
        assertThat(item.path("itemId").asText()).isEqualTo("item_9001");
        assertThat(item.path("price").asText()).as("价格复用选品广场的字符串小数口径").isEqualTo("128.00");
        assertThat(item.path("creditScore").asDouble()).isEqualTo(92.0d);
        assertThat(item.path("traceComplete").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("11.2 status=ENDED 需显式指定；越界 status → 400 + 1003")
    void explicitStatusFilterAndIllegalStatus() throws Exception {
        JsonNode ended = getJson("/prod/seckill/activities?status=ENDED");
        assertThat(ids(ended)).containsExactly("act_ended");
        assertThat(ended.at("/data/list/0/soldRatio").asDouble()).isEqualTo(1.0d);
        assertThat(ended.at("/data/list/0/remainingStock").asLong()).isZero();

        JsonNode upcoming = getJson("/prod/seckill/activities?status=UPCOMING");
        assertThat(ids(upcoming)).containsExactly("act_upcoming");

        MvcResult illegal = mvc.perform(get("/prod/seckill/activities?status=SELLING"))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(JSON.readTree(illegal.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("code").asInt()).isEqualTo(1003);
    }

    @Test
    @DisplayName("11.2 分页夹紧：pageSize=101→100、page=0→1")
    void paginationIsClamped() throws Exception {
        JsonNode huge = getJson("/prod/seckill/activities?pageSize=101");
        assertThat(huge.at("/data/pageSize").asInt()).isEqualTo(100);

        JsonNode zero = getJson("/prod/seckill/activities?page=0&pageSize=2");
        assertThat(zero.at("/data/page").asInt()).isEqualTo(1);
        assertThat(ids(zero)).hasSize(2);
        assertThat(zero.at("/data/total").asLong()).isEqualTo(3L);
    }

    @Test
    @DisplayName("11.2 详情：serverTime / soldRatio / purchaseLimit / myPurchasedQuantity")
    void detailCarriesCountdownBasisAndMyPurchasedQuantity() throws Exception {
        // 一人一单键按活动隔离：标准活动 act_1 的已抢件数不得串到 act_early_ongoing
        fixture.redis.setNx(fixture.userKey(ACCOUNT), "1", 5_400L);
        fixture.redis.setNx(fixture.userKey("act_early_ongoing", ACCOUNT), "2", 5_400L);

        JsonNode data = getJson("/prod/seckill/activities/act_early_ongoing").at("/data");

        assertThat(data.path("serverTime").asText()).isEqualTo(SeckillFixture.NOW_ONGOING);
        assertThat(data.path("myPurchasedQuantity").asInt()).isEqualTo(2);
        JsonNode activity = data.path("activity");
        assertThat(activity.path("actId").asText()).isEqualTo("act_early_ongoing");
        assertThat(activity.path("status").asText()).isEqualTo("ONGOING");
        assertThat(activity.path("soldRatio").asDouble()).isEqualTo(0.1d);
        assertThat(activity.path("purchaseLimit").asInt()).isEqualTo(2);
        assertThat(activity.path("item").path("itemId").asText()).isEqualTo("item_9001");
    }

    @Test
    @DisplayName("11.2 未参与时 myPurchasedQuantity=0；ENDED 仍可查详情（不可下单由下单接口拦）")
    void detailOfEndedActivityIsReadable() throws Exception {
        JsonNode data = getJson("/prod/seckill/activities/act_ended").at("/data");

        assertThat(data.path("myPurchasedQuantity").asInt()).isZero();
        assertThat(data.path("activity").path("status").asText()).isEqualTo("ENDED");
        assertThat(data.path("activity").path("remainingStock").asLong()).isZero();
    }

    @Test
    @DisplayName("11.2 活动不存在 → 404 + 3006")
    void unknownActivityIsNotFound() throws Exception {
        MvcResult result = mvc.perform(get("/prod/seckill/activities/act_missing")
                        .header("X-User-Id", Long.toString(ACCOUNT)))
                .andExpect(status().isNotFound())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull()).isTrue();
    }

    private JsonNode getJson(String path) throws Exception {
        MvcResult result = mvc.perform(get(path).header("X-User-Id", Long.toString(ACCOUNT)))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> ids(JsonNode body) {
        List<String> ids = new ArrayList<>();
        body.at("/data/list").forEach(row -> ids.add(row.path("actId").asText()));
        return ids;
    }
}