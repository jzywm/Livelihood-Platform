package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.support.WriteFixture;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * 任务 7.3 验收：上架幂等包裹（test-plan {@code UT-A08} / {@code UT-A10} / {@code SEC-08}，
 * 以及 {@code IT-01} 的「同键重放只落 1 行」）。
 *
 * <p>不连 Redis：真实 {@link IdempotencyExecutor} 配内存 {@code FakeIdempotencyStore}，
 * 因此断言的是「槽位键/ scene / TTL / 回放」的真实语义，而不是替身自己的行为。</p>
 */
class ItemSubmitIdempotencyTest {

    private static final long ACCOUNT_A = 100001L;

    private static final long ACCOUNT_B = 100002L;

    private static final String CLIENT_KEY = "idem-key-0001";

    private static final String SLOT_KEY = ItemSubmitFlow.SLOT_PREFIX + CLIENT_KEY;

    private WriteFixture fixture;

    private ItemSubmitFlow flow;

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
        flow = fixture.submit();
    }

    @Test
    @DisplayName("UT-A08 / IT-01 同键重放：返回首次 itemId、固定 REVIEWING、不新增行")
    void replayReturnsFirstItemIdWithoutNewRow() {
        ItemSubmitOutcome first = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));
        ItemSubmitOutcome replay = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));

        assertThat(first.itemId()).isEqualTo("item_1");
        assertThat(replay.itemId()).isEqualTo(first.itemId());
        assertThat(replay.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.idGenerator.tags()).hasSize(1);
        assertThat(fixture.idempotencyStore.lastClaimTtlSeconds())
                .isEqualTo(IdempotencyExecutor.DEFAULT_TTL_SECONDS);
        assertThat(fixture.idempotencyStore.lastCompleteTtlSeconds())
                .isEqualTo(IdempotencyExecutor.DEFAULT_TTL_SECONDS);
    }

    @Test
    @DisplayName("UT-A08 重放固定 REVIEWING：即使商品已被审核为 LISTED")
    void replayKeepsReviewingEvenAfterRowMovedOn() {
        ItemSubmitOutcome first = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));
        fixture.items.approve(1L, java.time.Instant.now(), "审****01", java.time.Instant.now());

        ItemSubmitOutcome replay = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));

        assertThat(replay.itemId()).isEqualTo(first.itemId());
        assertThat(replay.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.row(1L).getStatus()).isEqualTo("LISTED");
    }

    @Test
    @DisplayName("UT-A10 同键 24h TTL 过期后视为新请求，返回新商品号")
    void expiredKeyIsTreatedAsNewRequest() {
        ItemSubmitOutcome first = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));
        fixture.idempotencyStore.expire(SLOT_KEY);
        ItemSubmitOutcome second = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));

        assertThat(second.itemId()).isNotEqualTo(first.itemId());
        assertThat(second.itemId()).isEqualTo("item_2");
        assertThat(fixture.items.rowCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("SEC-08 跨账号复用同键 → 3008，不回放他人商品号、不新增行")
    void crossAccountReuseIsRejectedWith3008() {
        ItemSubmitOutcome first = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));

        IdempotencyException failure = catchThrowableOfType(
                () -> flow.submit(ACCOUNT_B, CLIENT_KEY, validBody("s_2")),
                IdempotencyException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.getCode()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.items.row(1L).getSupplierId()).isEqualTo("s_1");

        ResponseEntity<Envelope<Object>> response =
                handler.handleIdempotency(failure, new MockHttpServletRequest());
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(first.itemId()).isEqualTo("item_1");
    }

    @Test
    @DisplayName("缺 Idempotency-Key → 1001 / 400，不落库")
    void missingKeyIsRejectedWith1001() {
        for (String key : new String[]{null, "", "   "}) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.submit(ACCOUNT_A, key, validBody("s_1")),
                    ProdBusinessException.class);
            assertThat(failure).as("键为 [%s] 时应 1001", key).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_MISSING);

            ResponseEntity<Envelope<Object>> response =
                    handler.handleBusiness(failure, new MockHttpServletRequest());
            assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(response.getBody()).isNotNull();
            assertThat(response.getBody().code()).isEqualTo(ErrorCode.PARAM_MISSING);
        }
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("Idempotency-Key 超过 128 字符 → 1002 / 400")
    void tooLongKeyIsRejectedWith1002() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.submit(ACCOUNT_A, "k".repeat(129), validBody("s_1")),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("首次执行失败会释放槽位，同键可重试成功")
    void failedFirstExecutionReleasesTheSlot() {
        ProdBusinessException rejected = catchThrowableOfType(
                () -> flow.submit(ACCOUNT_A, CLIENT_KEY, bodyWithBatch("b_bad")),
                ProdBusinessException.class);
        assertThat(rejected).isNotNull();
        assertThat(fixture.items.rowCount()).isZero();

        ItemSubmitOutcome retried = flow.submit(ACCOUNT_A, CLIENT_KEY, validBody("s_1"));

        assertThat(retried.itemId()).isEqualTo("item_1");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
    }

    private static ItemCreateBody validBody(String supplierId) {
        return new ItemCreateBody(supplierId, "农资", "b_20260901001", null,
                "小麦种子", "50kg/袋", "128.00", "袋", List.of("oss/img-1.jpg"));
    }

    private static ItemCreateBody bodyWithBatch(String batchId) {
        return new ItemCreateBody("s_1", "农资", batchId, null,
                "小麦种子", null, "128.00", "袋", null);
    }
}