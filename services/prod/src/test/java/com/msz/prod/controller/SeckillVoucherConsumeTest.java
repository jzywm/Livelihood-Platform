package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.seckill.SeckillVoucherConsumeFlow;
import com.msz.prod.infrastructure.web.InternalTokenFilter;
import com.msz.prod.support.FakeSeckillRedisOps;
import com.msz.prod.support.SeckillFixture;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 本变更 8.1 验收：秒杀凭证内部核销（{@code POST /prod/internal/seckill/vouchers/{voucher}/consume}）。
 *
 * <p><b>为什么走 MockMvc 而不是直调用例</b>：三条验收（核销成功 / 二次 3007 / 缺 Token 401）里有两条
 * 是<b>通道级</b>行为——401 由 {@link InternalTokenFilter} 在进入 Controller 前产生，422/3007 由
 * {@link GlobalExceptionHandler} 翻译。只有把「真过滤器 + 真 advice + 真控制器」挂到 MockMvc 上，
 * 测的才是线上那条链路，而不是用例方法的返回值。</p>
 *
 * <p><b>不连 Redis</b>（裁决 Ruling 1：本机无 Redis 无 Docker）：{@link FakeSeckillRedisOps} 按生产脚本
 * {@code SeckillVoucherConsumeFlow.CONSUME_SCRIPT} 的意图实现「{@code HMGET} + {@code DEL} 单次 eval」，
 * 因此「一次性」是被真的验过的——第二次核销时键确实不存在。</p>
 *
 * <p><b>覆盖</b>：首次核销成功（返回 {@code actId}/{@code itemId}/{@code quantity}、键被删、全程只有一次
 * 原子 {@code eval}）；同一凭证二次核销 {@code 422 + 3007}；缺 {@code X-Internal-Token} → {@code 401 + 2001}
 * 且<b>不核销</b>（键仍在）；错 Token 同 401；无效/超长凭证 {@code 422 + 3007}；Redis 不可用
 * {@code 504 + 5002} 且凭证仍在；坏 Hash（缺 {@code itemId}）{@code 422 + 3007}。</p>
 */
class SeckillVoucherConsumeTest {

    /** 测试用内部 Token（真实值由部署方注入 {@code PROD_INTERNAL_TOKEN}，仓库不落真实值）。 */
    private static final String TOKEN = "test-internal-token";

    private static final String HEADER = InternalTokenFilter.HEADER_NAME;

    private static final ObjectMapper JSON = new ObjectMapper();

    private SeckillFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture();
        mvc = MockMvcBuilders.standaloneSetup(
                        new InternalSeckillController(new SeckillVoucherConsumeFlow(fixture.redis)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(TOKEN))
                .build();
    }

    @Test
    @DisplayName("8.1 首次核销成功：200 + data.{actId,itemId,quantity} + 凭证键被原子取删 + 全程仅一次 eval")
    void firstConsumeSucceedsAndDeletesVoucherAtomically() throws Exception {
        String voucher = issueVoucher("act_1", "item_9001", 2);
        String key = voucherKey(voucher);

        MvcResult result = consume(voucher, TOKEN);

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        JsonNode data = body.path("data");
        assertThat(data.path("actId").asText()).isEqualTo("act_1");
        assertThat(data.path("itemId").asText()).isEqualTo("item_9001");
        assertThat(data.path("quantity").asInt()).isEqualTo(2);

        assertThat(fixture.redis.hashOf(key)).as("核销即失效：Hash 键必须已被删除").isNull();
        assertThat(fixture.redis.ttlOf(key)).as("键删了 TTL 也一并消失").isNull();
        assertThat(fixture.redis.present(key)).as("凭证不再存在").isFalse();

        // 一次性必须是「一次原子取并删」：只有一条 seckill:consume 脚本，且 keys 指向该凭证键、无 ARGV。
        assertThat(fixture.redis.evalCount("seckill:consume")).isEqualTo(1L);
        FakeSeckillRedisOps.EvalCall call = fixture.redis.evalCalls().stream()
                .filter(each -> each.script().contains("seckill:consume"))
                .findFirst()
                .orElseThrow();
        assertThat(call.keys()).containsExactly(key);
        assertThat(call.args()).isEmpty();
        assertThat(fixture.redis.evalCount("seckill:voucher"))
                .as("核销不重写凭证：签发只有一条脚本，核销请求不产生第二条")
                .isEqualTo(1L);
    }

    @Test
    @DisplayName("8.1 二次核销 → 422 + 3007（凭证一次性，第二次取不到）")
    void secondConsumeIsRejectedWith3007() throws Exception {
        String voucher = issueVoucher("act_1", "item_9001", 1);
        assertThat(consume(voucher, TOKEN).getResponse().getStatus()).isEqualTo(200);

        MvcResult second = consume(voucher, TOKEN);

        assertThat(second.getResponse().getStatus()).isEqualTo(422);
        JsonNode body = JSON.readTree(second.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(3007);
        assertThat(body.path("data").isNull()).isTrue();
        assertThat(fixture.redis.hashOf(voucherKey(voucher))).isNull();
        assertThat(fixture.redis.evalCount("seckill:consume"))
                .as("每次请求各一次原子核销（第二次在 Redis 侧取不到）").isEqualTo(2L);
    }

    @Test
    @DisplayName("8.1 缺 Token → 401 + 2001，且请求不进入核销（凭证仍在）")
    void missingTokenIsUnauthorizedAndDoesNotConsume() throws Exception {
        String voucher = issueVoucher("act_1", "item_9001", 1);

        MvcResult result = consume(voucher, null);

        assertThat(result.getResponse().getStatus()).isEqualTo(401);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(2001);
        assertThat(fixture.redis.hashOf(voucherKey(voucher)))
                .as("filter 在 Controller 前返回，核销不能发生").isNotNull();
        assertThat(fixture.redis.evalCount("seckill:consume")).isZero();
    }

    @Test
    @DisplayName("8.1 错 Token → 401 + 2001；未配置 Token（空串）→ 同样 fail-closed 401")
    void wrongOrUnsetTokenIsUnauthorized() throws Exception {
        String voucher = issueVoucher("act_1", "item_9001", 1);

        assertThat(consume(voucher, "another-token").getResponse().getStatus()).isEqualTo(401);

        MockMvc unsetTokenMvc = MockMvcBuilders.standaloneSetup(
                        new InternalSeckillController(new SeckillVoucherConsumeFlow(fixture.redis)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(""))
                .build();
        MvcResult unset = unsetTokenMvc.perform(
                        post("/prod/internal/seckill/vouchers/" + voucher + "/consume").header(HEADER, TOKEN))
                .andReturn();
        assertThat(unset.getResponse().getStatus()).as("未配置 = fail-closed，一律 401").isEqualTo(401);
        assertThat(fixture.redis.hashOf(voucherKey(voucher))).as("401 均未触达核销").isNotNull();
    }

    @Test
    @DisplayName("8.1 凭证不存在 / 超长 / 件数坏 → 422 + 3007（无效凭证与已核销同码）")
    void invalidVoucherIsRejectedWith3007() throws Exception {
        assertError(consume("skv_not_exists", TOKEN), 422, 3007);
        assertError(consume("skv_" + "x".repeat(80), TOKEN), 422, 3007);

        String bad = "skv_bad_quantity";
        // 直接按生产写入脚本落一条「件数字段坏」的凭证（模拟脏数据），再核销 → 字段解析失败同按 3007。
        fixture.redis.eval(com.msz.prod.application.seckill.SeckillVoucherStore.ISSUE_SCRIPT,
                List.of(voucherKey(bad)),
                List.of("act_1", "item_9001", "abc", SeckillFixture.NOW_ONGOING, "900"));
        assertError(consume(bad, TOKEN), 422, 3007);
    }

    @Test
    @DisplayName("8.1 坏 Hash（缺 itemId）→ 422 + 3007（替身不宽于生产：缺失字段回 null，不是空串）")
    void corruptHashMissingItemIdIsRejectedWith3007() throws Exception {
        String voucher = "skv_missing_item_id";
        fixture.redis.putHash(voucherKey(voucher), Map.of("actId", "act_1", "quantity", "1"));

        assertError(consume(voucher, TOKEN), 422, 3007);
    }

    @Test
    @DisplayName("8.1 Redis 不可用 → 504 + 5002，且凭证仍在（取删未发生、可重试，不降级为核销成功）")
    void redisUnavailableReturns504AndKeepsVoucher() throws Exception {
        String voucher = issueVoucher("act_1", "item_9001", 1);
        fixture.redis.unavailable();

        MvcResult result = consume(voucher, TOKEN);

        assertThat(result.getResponse().getStatus()).isEqualTo(504);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(5002);
        assertThat(fixture.redis.hashOf(voucherKey(voucher)))
                .as("Redis 故障时不得消费：凭证必须还在，调用方可重试").isNotNull();
    }

    /** 签发一张凭证（走生产写入路径 {@code SeckillVoucherStore.issue}），返回凭证号。 */
    private String issueVoucher(String actId, String itemId, int quantity) {
        String voucher = "skv_consume_" + actId + "_" + quantity;
        fixture.voucherStore().issue(voucher, actId, itemId, quantity,
                Instant.parse(SeckillFixture.NOW_ONGOING));
        return voucher;
    }

    private String voucherKey(String voucher) {
        return "prod:seckill:voucher:" + voucher;
    }

    private MvcResult consume(String voucher, String token) throws Exception {
        var request = post("/prod/internal/seckill/vouchers/" + voucher + "/consume");
        if (token != null) {
            request.header(HEADER, token);
        }
        return mvc.perform(request).andReturn();
    }

    private static void assertError(MvcResult result, int httpStatus, int code) throws Exception {
        assertThat(result.getResponse().getStatus()).isEqualTo(httpStatus);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(code);
    }
}