package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.SeckillOrderOutcome;
import com.msz.prod.pojo.dto.SeckillOrderBody;
import com.msz.prod.support.FakeSeckillRedisOps;
import com.msz.prod.support.SeckillFixture;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

/**
 * 任务 11.3 验收：Redis 闸门（预热 + 单次 Lua 的限购 / 一人一单 / 库存扣减）。
 *
 * <p>覆盖：{@code stock - sold} 预热到 {@code prod:seckill:stock:{actId}:{spec}}（{@code SET NX} 不覆盖）、
 * 单次 {@code eval} 内完成 {@code SETNX} 一人一单（TTL = 距 {@code end_at} 剩余秒）、
 * {@code quantity ≥ 1} 与限购校验、{@code DECRBY} 后 {@code < 0} 则回补并返回 {@code 3007}；
 * 以及 <b>Redis 不可用即拒绝服务、不降级为无限购</b>。</p>
 */
class SeckillRedisGateTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final long ACCOUNT = 1001L;

    private static final long OTHER_ACCOUNT = 1002L;

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture().seedOngoingActivity();
    }

    @Test
    @DisplayName("11.3 预热：stock - sold = 90 写 {actId}:{spec}，已存在的键不被旧值覆盖")
    void warmUpWritesRemainingOncePerSpec() {
        assertThat(fixture.gate().warmUp(SeckillFixture.ACT_ID, "", 90L, 5_400L)).isTrue();
        assertThat(fixture.redis.stockOf(fixture.stockKey())).isEqualTo(90L);
        assertThat(fixture.redis.ttlOf(fixture.stockKey())).isEqualTo(5_400L);

        assertThat(fixture.gate().warmUp(SeckillFixture.ACT_ID, "", 5L, 5_400L))
                .as("SET NX：活动进行中不把已被扣减的余量写回旧值")
                .isFalse();
        assertThat(fixture.redis.stockOf(fixture.stockKey())).isEqualTo(90L);
        assertThat(fixture.redis.setNxCalls()).contains(fixture.stockKey());
    }

    @Test
    @DisplayName("11.3 单次 Lua：SETNX 一人一单（TTL=距 end_at 剩余秒）+ 限购 + DECRBY 扣减")
    void gateRunsSingleLuaWithSetNxAndDecrby() {
        SeckillOrderOutcome outcome = fixture.orderFlow()
                .order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));

        assertThat(outcome.remainingStock()).isEqualTo(89L);
        List<FakeSeckillRedisOps.EvalCall> gateCalls = fixture.redis.evalCalls().stream()
                .filter(call -> call.script().contains("seckill:gate"))
                .toList();
        assertThat(gateCalls).as("闸门只 eval 一次（原子完成三件事）").hasSize(1);
        FakeSeckillRedisOps.EvalCall gate = gateCalls.get(0);
        assertThat(gate.keys()).containsExactly(fixture.userKey(ACCOUNT), fixture.stockKey());
        assertThat(gate.args()).as("quantity / purchaseLimit / ttl").containsExactly("1", "2", "5400");
        assertThat(gate.script()).contains("setnx", "decrby", "incrby", "expire");
        assertThat(fixture.redis.ttlOf(fixture.userKey(ACCOUNT)))
                .as("一人一单 TTL = 距 end_at 剩余秒")
                .isEqualTo(5_400L);
        assertThat(fixture.redis.stockOf(fixture.stockKey())).isEqualTo(89L);
    }

    @Test
    @DisplayName("11.3 一人一单：同账号第二次下单 3007，库存不再扣减")
    void secondOrderFromSameAccountIsRejected() {
        fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));

        ProdBusinessException rejected = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(rejected).isNotNull();
        assertThat(rejected.code()).isEqualTo(3007);
        assertThat(fixture.redis.stockOf(fixture.stockKey()))
                .as("被拒绝的一单不得二次扣减热点库存").isEqualTo(89L);
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold()).isEqualTo(11);

        SeckillOrderOutcome otherAccount = fixture.orderFlow()
                .order(OTHER_ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));
        assertThat(otherAccount.remainingStock()).as("另一账号仍可抢").isEqualTo(88L);
    }

    @Test
    @DisplayName("11.3 限购：quantity > purchaseLimit → 3007，不占用一人一单键、不扣库存")
    void quantityOverPurchaseLimitIsRejectedBeforeConsumingStock() {
        ProdBusinessException rejected = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(3)),
                ProdBusinessException.class);

        assertThat(rejected).isNotNull();
        assertThat(rejected.code()).isEqualTo(3007);
        assertThat(fixture.redis.stockOf(fixture.stockKey())).isEqualTo(90L);
        assertThat(fixture.redis.present(fixture.userKey(ACCOUNT)))
                .as("限购拦截不得把用户的购买资格用掉").isFalse();
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold()).isEqualTo(10);
    }

    @Test
    @DisplayName("11.3 售罄：DECRBY 后 <0 → INCRBY 回补 + DEL 一人一单键，仍返回 3007")
    void soldOutRollsBackStockAndPurchaseChance() {
        // 预热成 0 模拟「活动已被别人抢空」：DB 行仍有余量，热点余量已为 0
        fixture.redis.setNx(fixture.stockKey(), "0", 5_400L);

        ProdBusinessException rejected = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(rejected).isNotNull();
        assertThat(rejected.code()).isEqualTo(3007);
        assertThat(fixture.redis.stockOf(fixture.stockKey())).as("回补后仍是 0（不多退）").isZero();
        assertThat(fixture.redis.present(fixture.userKey(ACCOUNT)))
                .as("售罄不得吞掉一人一单资格，补货后可再抢").isFalse();
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold()).isEqualTo(10);
    }

    @Test
    @DisplayName("11.3 闸门脚本分支：quantity < 1 由 Lua 直接返回 -4（1002 由用例前置拦截）")
    void gateScriptRejectsNonPositiveQuantity() {
        SeckillStockGate.Result result = fixture.gate()
                .acquire(SeckillFixture.ACT_ID, "", ACCOUNT, 0, 2, 5_400L);

        assertThat(result.outcome()).isEqualTo(SeckillStockGate.Outcome.INVALID_QUANTITY);
        assertThat(fixture.redis.present(fixture.userKey(ACCOUNT))).isFalse();
    }

    @Test
    @DisplayName("11.3 Redis 不可用：拒绝服务 504 + 5002，不降级为无限购（DB/库存/凭证均未动）")
    void redisUnavailableRefusesServiceInsteadOfUnlimitedFallback() throws Exception {
        fixture.redis.unavailable();
        int soldBefore = fixture.skus.row(SeckillFixture.SKU_ID).getSold();

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);
        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(5002);
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold())
                .as("未扣 DB 账本 → 不存在「Redis 挂了就无限购放行」的降级路径")
                .isEqualTo(soldBefore);
        assertThat(fixture.redis.evalCalls())
                .as("Redis 不可用时不执行任何 Lua（闸门 / 凭证都不该被放行）")
                .isEmpty();

        MvcResult result = fixture.mvc().perform(post("/prod/seckill/activities/" + SeckillFixture.ACT_ID + "/order")
                        .header("X-User-Id", Long.toString(ACCOUNT))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"quantity\":1}"))
                .andExpect(status().isGatewayTimeout())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(5002);
        assertThat(body.path("data").isNull()).isTrue();
    }
}