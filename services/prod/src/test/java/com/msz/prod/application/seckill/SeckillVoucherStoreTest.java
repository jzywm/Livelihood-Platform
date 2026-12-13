package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.support.SeckillFixture;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 秒杀凭证签发（{@link SeckillVoucherStore}）的字段归一与失败语义。
 *
 * <p>凭证是 TRADE 建单时按 C-16 三元校验的对象（一次性 / 未过期 / 与 {@code itemId} 匹配），
 * 因此这里断言的是<b>写进 Redis 的实际字段</b>：</p>
 * <ul>
 *   <li>可空入参归一为空串（{@code actId} / {@code itemId} / {@code issued_at}），不写 {@code "null"}；</li>
 *   <li>TTL 固定 15 分钟（{@link SeckillRedisKeys#VOUCHER_TTL_SECONDS}）；</li>
 *   <li>Redis 不可用 ⇒ {@code 504 + 5002}，<b>不返回「无凭证的成功」</b>。</li>
 * </ul>
 */
class SeckillVoucherStoreTest {

    @Test
    @DisplayName("可空字段归一为空串；quantity 与 issued_at 按契约形态写入，TTL 15 分钟")
    void issueNormalisesNullableFields() {
        SeckillFixture fixture = new SeckillFixture();
        SeckillVoucherStore store = fixture.voucherStore();

        store.issue("skv_7", null, null, 2, null);

        String key = SeckillRedisKeys.voucherKey("skv_7");
        Map<String, String> fields = fixture.redis.hashOf(key);
        assertThat(fields).isNotNull();
        assertThat(fields)
                .containsEntry(SeckillRedisKeys.FIELD_ACT_ID, "")
                .containsEntry(SeckillRedisKeys.FIELD_ITEM_ID, "")
                .containsEntry(SeckillRedisKeys.FIELD_QUANTITY, "2")
                .containsEntry(SeckillRedisKeys.FIELD_ISSUED_AT, "");
        assertThat(fixture.redis.ttlOf(key)).isEqualTo(SeckillRedisKeys.VOUCHER_TTL_SECONDS);
        assertThat(SeckillRedisKeys.VOUCHER_TTL_SECONDS).isEqualTo(900L);
    }

    @Test
    @DisplayName("非空字段按入参原样写入（issued_at 用 ISO-8601，TRADE 侧可解析）")
    void issueWritesProvidedFields() {
        SeckillFixture fixture = new SeckillFixture();
        Instant issuedAt = Instant.parse("2026-11-11T00:30:00Z");

        fixture.voucherStore().issue("skv_8", "act_1", "item_9001", 1, issuedAt);

        Map<String, String> fields = fixture.redis.hashOf(SeckillRedisKeys.voucherKey("skv_8"));
        assertThat(fields)
                .containsEntry(SeckillRedisKeys.FIELD_ACT_ID, "act_1")
                .containsEntry(SeckillRedisKeys.FIELD_ITEM_ID, "item_9001")
                .containsEntry(SeckillRedisKeys.FIELD_QUANTITY, "1")
                .containsEntry(SeckillRedisKeys.FIELD_ISSUED_AT, issuedAt.toString());
    }

    @Test
    @DisplayName("Redis 不可用：签发按 5002 失败，不返回「无凭证的成功」")
    void issueFailsWithDependencyTimeoutWhenRedisIsDown() {
        StringRedisOps redisOps = mock(StringRedisOps.class);
        when(redisOps.evalInteger(anyString(), anyList(), anyList()))
                .thenThrow(new IllegalStateException("Redis 不可用（测试替身）"));
        SeckillVoucherStore store = new SeckillVoucherStore(redisOps);

        ProdBusinessException failure = catchThrowableOfType(
                () -> store.issue("skv_9", "act_1", "item_9001", 1, Instant.now()),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(5002);
        assertThat(failure.getMessage()).contains("写入秒杀凭证失败").contains("skv_9");
    }
}