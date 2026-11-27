package com.msz.prod.application.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemDelistOutcome;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.FakeEvidencePort;
import com.msz.prod.support.WriteFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * 任务 7.5 验收：主动下架（test-plan {@code UT-A13} / {@code IT-04}）。
 *
 * <p>覆盖：本人 {@code LISTED} → {@code DELISTED}、写 {@code delisted_at} 与下架原因并留痕、
 * 返回 {@code itemId/status/delistedAt}；重复下架 {@code 3007}、他人商品 {@code 2002}、
 * 不物理删除（行仍在，仅状态与留痕列变化）。</p>
 */
class ItemDelistTest {

    private static final long ACCOUNT_A = 100001L;

    private WriteFixture fixture;

    private ItemDelistFlow flow;

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
        fixture.items
                .add(9001L, "s_1", "农资", "在售商品", "128.00", "袋", "LISTED", "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "待审核商品", "1.00", "袋", "REVIEWING", "2026-09-02T10:00:00Z")
                .add(9003L, "s_2", "食材", "他人商品", "9.50", "盒", "LISTED", "2026-09-03T10:00:00Z");
        flow = fixture.delist();
    }

    @Test
    @DisplayName("UT-A13 主动下架：DELISTED + delistedAt + 留痕 1 条，不物理删除")
    void delistMovesToListedToDelistedWithEvidence() {
        int rowsBefore = fixture.items.rowCount();

        ItemDelistOutcome outcome = flow.delist(ACCOUNT_A, "item_9001");

        assertThat(outcome.itemId()).isEqualTo("item_9001");
        assertThat(outcome.status()).isEqualTo("DELISTED");
        assertThat(outcome.delistedAt()).isNotNull();

        assertThat(fixture.items.rowCount()).as("下架不得物理删除").isEqualTo(rowsBefore);
        ItemEntity row = fixture.items.row(9001L);
        assertThat(row).isNotNull();
        assertThat(row.getStatus()).isEqualTo("DELISTED");
        assertThat(row.getDelistedAt()).isEqualTo(outcome.delistedAt());
        assertThat(row.getDelistReason()).isEqualTo(ItemDelistFlow.DELIST_REASON);
        assertThat(row.getUpdatedAt()).isEqualTo(outcome.delistedAt());

        assertThat(fixture.evidence.count()).isEqualTo(1);
        FakeEvidencePort.Recorded recorded = fixture.evidence.last();
        assertThat(recorded).isNotNull();
        assertThat(recorded.record().itemId()).isEqualTo("item_9001");
        assertThat(recorded.record().status()).isEqualTo("DELISTED");
        assertThat(recorded.record().delistedAt()).isEqualTo(outcome.delistedAt());
        assertThat(recorded.record().delistReason()).isEqualTo(ItemDelistFlow.DELIST_REASON);
    }

    @Test
    @DisplayName("UT-A13 重复下架 → 3007，不产生第二条留痕")
    void repeatedDelistIsRejectedWith3007() {
        flow.delist(ACCOUNT_A, "item_9001");

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.delist(ACCOUNT_A, "item_9001"), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(mappedStatus(failure.code())).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(fixture.evidence.count()).isEqualTo(1);
        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("DELISTED");
    }

    @Test
    @DisplayName("非 LISTED（REVIEWING）→ 3007")
    void nonListedItemIsRejectedWith3007() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.delist(ACCOUNT_A, "item_9002"), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(fixture.evidence.count()).isZero();
    }

    @Test
    @DisplayName("IT-04 越权：他人商品 2002、无绑定账号 2002")
    void delistingSomeoneElsesItemIsRejectedWith2002() {
        ProdBusinessException otherItem = catchThrowableOfType(
                () -> flow.delist(ACCOUNT_A, "item_9003"), ProdBusinessException.class);
        assertThat(otherItem).isNotNull();
        assertThat(otherItem.code()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(mappedStatus(otherItem.code())).isEqualTo(HttpStatus.FORBIDDEN);

        ProdBusinessException notBound = catchThrowableOfType(
                () -> flow.delist(100003L, "item_9001"), ProdBusinessException.class);
        assertThat(notBound).isNotNull();
        assertThat(notBound.code()).isEqualTo(ErrorCode.FORBIDDEN);

        ProdBusinessException disabled = catchThrowableOfType(
                () -> flow.delist(100004L, "item_9001"), ProdBusinessException.class);
        assertThat(disabled).isNotNull();
        assertThat(disabled.code()).isEqualTo(ErrorCode.FORBIDDEN);

        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("LISTED");
        assertThat(fixture.items.row(9003L).getStatus()).isEqualTo("LISTED");
        assertThat(fixture.evidence.count()).isZero();
    }

    @Test
    @DisplayName("商品不存在/编号非法 → 3006")
    void missingItemIsRejectedWith3006() {
        ProdBusinessException missing = catchThrowableOfType(
                () -> flow.delist(ACCOUNT_A, "item_999999"), ProdBusinessException.class);
        assertThat(missing).isNotNull();
        assertThat(missing.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);

        ProdBusinessException badId = catchThrowableOfType(
                () -> flow.delist(ACCOUNT_A, "not-an-item"), ProdBusinessException.class);
        assertThat(badId).isNotNull();
        assertThat(badId.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    private HttpStatus mappedStatus(int code) {
        ResponseEntity<Envelope<Object>> response =
                handler.handleBusiness(new ProdBusinessException(code, "test"), new MockHttpServletRequest());
        return HttpStatus.valueOf(response.getStatusCode().value());
    }
}