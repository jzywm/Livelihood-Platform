package com.msz.prod.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.idempotency.RedisIdempotencyStore;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.support.FakeIdempotencyStore;
import com.msz.prod.support.FakeStringRedisOps;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * 幂等装配单测（test-plan {@code UT-A09}）：{@code ProdConfiguration} 是
 * {@link IdempotencyExecutor} + {@link RedisIdempotencyStore} 的唯一注入点，
 * 槽位键 {@code prod:item:create:{客户端键}}、scene {@code prod:item:create:{supplierId}}、TTL 24h；
 * 缺键 → 1001/400，同键跨账号 → 3008/409。
 *
 * <p>不依赖真实 Redis：执行器与 Store 的行为用 {@link FakeIdempotencyStore} 驱动，
 * 「键真正落到 Redis 时带什么前缀」用 {@link FakeStringRedisOps} 断言。</p>
 */
class IdempotencyAssemblyTest {

    private static final String SCENE_SUPPLIER_A = "prod:item:create:sup_A";
    private static final String SCENE_SUPPLIER_B = "prod:item:create:sup_B";
    private static final String SLOT_KEY = "prod:item:create:key-1";
    private static final String REDIS_SLOT_KEY = "msz:idempotency:" + SLOT_KEY;
    private static final long TWENTY_FOUR_HOURS = 86_400L;

    private final FakeIdempotencyStore store = new FakeIdempotencyStore();
    private final ProdProperties properties = new ProdProperties();
    private final ProdConfiguration configuration = new ProdConfiguration(new MockEnvironment());
    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    void configurationIsTheOnlyAssemblyPointForTheIdempotencyPair() {
        IdempotencyStore assembled = configuration.idempotencyStore(new FakeStringRedisOps());

        assertThat(assembled).isInstanceOf(RedisIdempotencyStore.class);
        assertThat(configuration.idempotencyExecutor(store, properties)).isNotNull();
    }

    @Test
    void executorKeepsTheTwentyFourHourTtl() {
        IdempotencyExecutor executor = configuration.idempotencyExecutor(store, properties);

        String first = executor.execute(SCENE_SUPPLIER_A, SLOT_KEY, () -> "item_9001");

        assertThat(first).isEqualTo("item_9001");
        assertThat(store.lastClaimTtlSeconds()).isEqualTo(TWENTY_FOUR_HOURS);
        assertThat(store.lastCompleteTtlSeconds()).isEqualTo(TWENTY_FOUR_HOURS);
        assertThat(properties.getIdempotency().getTtlSeconds())
                .isEqualTo(IdempotencyExecutor.DEFAULT_TTL_SECONDS);
    }

    @Test
    void replayReturnsTheFirstPayloadWithoutRunningTheActionAgain() {
        IdempotencyExecutor executor = configuration.idempotencyExecutor(store, properties);
        AtomicInteger runs = new AtomicInteger();

        String first = executor.execute(SCENE_SUPPLIER_A, SLOT_KEY, () -> {
            runs.incrementAndGet();
            return "item_9001";
        });
        String replay = executor.execute(SCENE_SUPPLIER_A, SLOT_KEY, () -> {
            runs.incrementAndGet();
            return "item_9999";
        });

        assertThat(replay).isEqualTo(first).isEqualTo("item_9001");
        assertThat(runs).hasValue(1);
    }

    @Test
    void missingKeyIs1001AndMapsTo400() {
        IdempotencyExecutor executor = configuration.idempotencyExecutor(store, properties);

        IdempotencyException absent = catchThrowableOfType(
                () -> executor.execute(SCENE_SUPPLIER_A, null, () -> "item_9001"), IdempotencyException.class);
        IdempotencyException blank = catchThrowableOfType(
                () -> executor.execute(SCENE_SUPPLIER_A, "   ", () -> "item_9001"), IdempotencyException.class);

        assertThat(absent).isNotNull();
        assertThat(absent.getCode()).isEqualTo(ErrorCode.PARAM_MISSING);
        assertThat(blank).isNotNull();
        assertThat(blank.getCode()).isEqualTo(ErrorCode.PARAM_MISSING);

        ResponseEntity<Envelope<Object>> response = handler.handleIdempotency(absent, new MockHttpServletRequest());

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.PARAM_MISSING);
        assertThat(response.getBody().data()).isNull();
    }

    @Test
    void sameKeyAcrossAccountsIs3008AndMapsTo409() {
        IdempotencyExecutor executor = configuration.idempotencyExecutor(store, properties);

        assertThat(executor.execute(SCENE_SUPPLIER_A, SLOT_KEY, () -> "item_9001")).isEqualTo("item_9001");

        IdempotencyException crossAccount = catchThrowableOfType(
                () -> executor.execute(SCENE_SUPPLIER_B, SLOT_KEY, () -> "item_9002"), IdempotencyException.class);

        assertThat(crossAccount).isNotNull();
        assertThat(crossAccount.getCode()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);

        ResponseEntity<Envelope<Object>> response =
                handler.handleIdempotency(crossAccount, new MockHttpServletRequest());
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);

        // 他人复用同一 Idempotency-Key 不得回放、更不得被覆盖成本人的结果
        assertThat(store.find(SLOT_KEY)).isNotNull();
        assertThat(store.find(SLOT_KEY).bizScene()).isEqualTo(SCENE_SUPPLIER_A);
        assertThat(store.find(SLOT_KEY).responsePayload()).isEqualTo("item_9001");
    }

    @Test
    void slotKeyCarriesTheProdPrefixAndTtlIntoRedis() {
        FakeStringRedisOps redis = new FakeStringRedisOps();
        IdempotencyStore redisStore = configuration.idempotencyStore(redis);
        IdempotencyExecutor executor = configuration.idempotencyExecutor(redisStore, properties);

        executor.execute(SCENE_SUPPLIER_A, SLOT_KEY, () -> "item_9001");

        assertThat(redis.keys()).containsExactlyInAnyOrder(REDIS_SLOT_KEY, REDIS_SLOT_KEY + ":result");
        assertThat(redis.ttlOf(REDIS_SLOT_KEY)).isEqualTo(TWENTY_FOUR_HOURS);
        assertThat(redis.ttlOf(REDIS_SLOT_KEY + ":result")).isEqualTo(TWENTY_FOUR_HOURS);
        assertThat(redis.get(REDIS_SLOT_KEY)).endsWith("#" + SCENE_SUPPLIER_A);
        assertThat(redis.get(REDIS_SLOT_KEY + ":result")).contains("item_9001");
    }
}