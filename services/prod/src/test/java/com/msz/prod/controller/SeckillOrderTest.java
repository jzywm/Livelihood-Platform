package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.SeckillFixture;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * 任务 11.5 验收：秒杀凭证与错误码（{@code POST /prod/seckill/activities/{actId}/order}）。
 *
 * <p>覆盖：{@code seckillVoucher = skv_ + 全局号}、凭证 Hash 落
 * {@code prod:seckill:voucher:{voucher}}（{@code actId}/{@code itemId}/{@code quantity}/{@code issued_at}，
 * TTL 15 分钟）、{@code orderId} 返回 {@code null}；活动非 {@code ONGOING} / 售罄 / 超限购
 * {@code 3007}、{@code quantity} 非法 {@code 1002}、活动不存在 {@code 3006}。</p>
 */
class SeckillOrderTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final long ACCOUNT = 1001L;

    private SeckillFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture().seedOngoingActivity();
        fixture.activities
                .add("act_upcoming", "item_9001", "77.00", 2, "UPCOMING",
                        "2026-11-11T12:00:00Z", "2026-11-11T14:00:00Z")
                .add("act_ended", "item_9001", "66.00", 2, "ENDED",
                        "2026-11-10T20:00:00Z", "2026-11-10T22:00:00Z")
                .add("act_empty", "item_9001", "55.00", 2, "ONGOING",
                        "2026-11-11T00:00:00Z", "2026-11-11T02:00:00Z");
        fixture.skus
                .add(11002L, "act_upcoming", "", 10, 0)
                .add(11003L, "act_ended", "", 10, 0)
                .add(11004L, "act_empty", "", 10, 10);
        mvc = fixture.mvc();
    }

    @Test
    @DisplayName("11.5 成功：skv_ 凭证 + orderId=null + DEDUCTED + DB 余量；凭证 Hash 四字段 TTL 900s")
    void successfulOrderIssuesVoucherWithFifteenMinuteTtl() throws Exception {
        MvcResult result = postJson(SeckillFixture.ACT_ID, "{\"quantity\":1}");

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        JsonNode data = body.path("data");
        assertThat(data.has("orderId")).as("契约 required 且可空：键必须存在").isTrue();
        assertThat(data.path("orderId").isNull()).as("本接口不代建 TRADE 订单").isTrue();
        assertThat(data.path("actId").asText()).isEqualTo(SeckillFixture.ACT_ID);
        assertThat(data.path("deductStatus").asText()).isEqualTo("DEDUCTED");
        assertThat(data.path("remainingStock").asLong()).isEqualTo(89L);
        String voucher = data.path("seckillVoucher").asText();
        assertThat(voucher).startsWith("skv_");

        String voucherKey = "prod:seckill:voucher:" + voucher;
        Map<String, String> fields = fixture.redis.hashOf(voucherKey);
        assertThat(fields).isNotNull();
        assertThat(fields.get("actId")).isEqualTo(SeckillFixture.ACT_ID);
        assertThat(fields.get("itemId")).isEqualTo("item_9001");
        assertThat(fields.get("quantity")).isEqualTo("1");
        assertThat(fields.get("issued_at")).isEqualTo(SeckillFixture.NOW_ONGOING);
        assertThat(fixture.redis.ttlOf(voucherKey)).as("凭证 TTL 15 分钟").isEqualTo(900L);
        assertThat(fixture.idGenerator.tags()).containsExactly("seckill");
    }

    @Test
    @DisplayName("11.5 活动非 ONGOING（预告 / 已结束）→ 422 + 3007")
    void nonOngoingActivityIsRejected() throws Exception {
        assertError(postJson("act_upcoming", "{\"quantity\":1}"), 422, 3007);
        assertError(postJson("act_ended", "{\"quantity\":1}"), 422, 3007);
    }

    @Test
    @DisplayName("11.5 售罄 → 422 + 3007，且不签发凭证")
    void soldOutActivityIsRejected() throws Exception {
        assertError(postJson("act_empty", "{\"quantity\":1}"), 422, 3007);
        assertThat(fixture.redis.evalCount("seckill:voucher")).isZero();
    }

    @Test
    @DisplayName("11.5 超出限购 → 422 + 3007")
    void quantityOverLimitIsRejected() throws Exception {
        assertError(postJson(SeckillFixture.ACT_ID, "{\"quantity\":3}"), 422, 3007);
        assertThat(fixture.redis.evalCount("seckill:voucher")).isZero();
    }

    @Test
    @DisplayName("11.5 quantity 非法（0 / 负数 / 缺失 / 非整数）→ 400 + 1002")
    void illegalQuantityIsRejectedWith1002() throws Exception {
        assertError(postJson(SeckillFixture.ACT_ID, "{\"quantity\":0}"), 400, 1002);
        assertError(postJson(SeckillFixture.ACT_ID, "{\"quantity\":-2}"), 400, 1002);
        assertError(postJson(SeckillFixture.ACT_ID, "{}"), 400, 1002);
        assertError(postJson(SeckillFixture.ACT_ID, "{\"quantity\":\"two\"}"), 400, 1002);
        assertThat(fixture.redis.evalCount("seckill:gate"))
                .as("参数非法时不得进入闸门").isZero();
    }

    @Test
    @DisplayName("11.5 活动不存在 → 404 + 3006")
    void unknownActivityIsRejectedWith3006() throws Exception {
        assertError(postJson("act_missing", "{\"quantity\":1}"), 404, 3006);
    }

    private MvcResult postJson(String actId, String body) throws Exception {
        return mvc.perform(post("/prod/seckill/activities/" + actId + "/order")
                        .header("X-User-Id", Long.toString(ACCOUNT))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andReturn();
    }

    private static void assertError(MvcResult result, int httpStatus, int code) throws Exception {
        assertThat(result.getResponse().getStatus()).isEqualTo(httpStatus);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(code);
        assertThat(body.path("data").isNull()).isTrue();
    }
}