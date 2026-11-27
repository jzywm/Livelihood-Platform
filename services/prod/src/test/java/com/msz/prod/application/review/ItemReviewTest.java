package com.msz.prod.application.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.domain.ItemStatus;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemReviewOutcome;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.FakeEvidencePort;
import com.msz.prod.support.WriteFixture;
import java.util.Arrays;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * 任务 7.4 验收：审核动作（test-plan {@code UT-A01} / {@code UT-A02} / {@code SEC-03}）。
 *
 * <p>覆盖：通过 → {@code LISTED} + 回填审核时间/脱敏审核人 + 留痕 1 条；
 * 驳回 → {@code DRAFT} + 理由复用 {@code delist_reason}（不新增第六个枚举值）；
 * {@code reason} 缺失/超长 {@code 1002}、非 {@code REVIEWING} {@code 3007}、越权 {@code 2002}。</p>
 */
class ItemReviewTest {

    private static final long UNBOUND_ACCOUNT = 100003L;

    private static final long SUPPLIER_ACCOUNT = 100001L;

    private WriteFixture fixture;

    private ItemReviewFlow flow;

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
        fixture.items
                .add(9001L, "s_1", "农资", "待审核商品", "128.00", "袋", "REVIEWING", "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "在售商品", "128.00", "袋", "LISTED", "2026-09-02T10:00:00Z")
                .add(9003L, "s_2", "食材", "他人待审", "9.50", "盒", "REVIEWING", "2026-09-03T10:00:00Z")
                .add(9004L, "s_1", "农资", "草稿商品", "1.00", "袋", "DRAFT", "2026-09-04T10:00:00Z")
                .add(9005L, "s_1", "农资", "强制下架商品", "1.00", "袋",
                        "FORCE_DELISTED", "2026-09-05T10:00:00Z");
        flow = fixture.review();
    }

    @Test
    @DisplayName("UT-A01 审核通过：LISTED + 回填 reviewedAt/reviewedBy（脱敏）+ 留痕 1 条")
    void approveMovesToToListedWithMaskedReviewerAndEvidence() {
        ItemReviewOutcome outcome = flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "APPROVE", null);

        assertThat(outcome.itemId()).isEqualTo("item_9001");
        assertThat(outcome.status()).isEqualTo("LISTED");
        assertThat(outcome.reviewedAt()).isNotNull();
        assertThat(outcome.reviewedBy()).isEqualTo(ReviewerMask.of(UNBOUND_ACCOUNT));
        assertThat(outcome.reason()).isNull();

        ItemEntity row = fixture.items.row(9001L);
        assertThat(row.getStatus()).isEqualTo("LISTED");
        assertThat(row.getReviewedAt()).isEqualTo(outcome.reviewedAt());
        assertThat(row.getReviewedBy()).isEqualTo(outcome.reviewedBy());

        assertThat(fixture.evidence.count()).isEqualTo(1);
        FakeEvidencePort.Recorded recorded = fixture.evidence.last();
        assertThat(recorded).isNotNull();
        assertThat(recorded.record().itemId()).isEqualTo("item_9001");
        assertThat(recorded.record().status()).isEqualTo("LISTED");
        assertThat(recorded.record().reviewedAt()).isEqualTo(outcome.reviewedAt());
        assertThat(recorded.record().reviewedBy()).isEqualTo(outcome.reviewedBy());
        assertThat(recorded.occurredAt()).isEqualTo(outcome.reviewedAt());
    }

    @Test
    @DisplayName("SEC-03 审核人脱敏：不回显原始账户号")
    void reviewedByIsMasked() {
        ItemReviewOutcome outcome = flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "APPROVE", null);

        assertThat(outcome.reviewedBy()).startsWith("审****").contains("*");
        assertThat(outcome.reviewedBy()).doesNotContain(Long.toString(UNBOUND_ACCOUNT));
        assertThat(outcome.reviewedBy()).isEqualTo("审****03");
    }

    @Test
    @DisplayName("UT-A01 审核驳回：退回 DRAFT、理由落 delist_reason、不新增第六个枚举值")
    void rejectReturnsToDraftAndReusesDelistReason() {
        String reason = "检测报告已过期，请补充近 6 个月内的报告";

        ItemReviewOutcome outcome = flow.review(UNBOUND_ACCOUNT, "REGULATOR", "item_9001", "REJECT", reason);

        assertThat(outcome.status()).isEqualTo("DRAFT");
        assertThat(outcome.reason()).isEqualTo(reason);
        assertThat(outcome.reviewedAt()).isNotNull();
        assertThat(outcome.reviewedBy()).isEqualTo("审****03");

        ItemEntity row = fixture.items.row(9001L);
        assertThat(row.getStatus()).isEqualTo("DRAFT");
        assertThat(row.getDelistReason()).isEqualTo(reason);
        assertThat(row.getReviewedAt())
                .as("驳回同样回填 reviewed_at（审核留痕，不新增列）")
                .isEqualTo(outcome.reviewedAt());
        assertThat(row.getReviewedBy())
                .as("驳回同样回填 reviewed_by（脱敏审核人）")
                .isEqualTo(outcome.reviewedBy());

        assertThat(fixture.evidence.count()).isEqualTo(1);
        assertThat(fixture.evidence.last().record().status()).isEqualTo("DRAFT");
        assertThat(fixture.evidence.last().record().delistReason()).isEqualTo(reason);

        assertThat(Arrays.stream(ItemStatus.values()).map(Enum::name).toList())
                .containsExactly("DRAFT", "REVIEWING", "LISTED", "DELISTED", "FORCE_DELISTED")
                .doesNotContain("REJECTED");
    }

    @Test
    @DisplayName("驳回理由 1~255：缺失/空白/超长 → 1002，恰好 255 放行")
    void rejectReasonLengthIsEnforced() {
        for (String reason : new String[]{null, "", "   "}) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "REJECT", reason),
                    ProdBusinessException.class);
            assertThat(failure).as("理由为 [%s] 时应 1002", reason).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        }

        ProdBusinessException tooLong = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "REJECT", "理".repeat(256)),
                ProdBusinessException.class);
        assertThat(tooLong).isNotNull();
        assertThat(tooLong.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");

        String maxLength = "理".repeat(255);
        ItemReviewOutcome accepted =
                flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "REJECT", maxLength);
        assertThat(accepted.reason()).hasSize(255);
        assertThat(fixture.items.row(9001L).getDelistReason()).hasSize(255);
    }

    @Test
    @DisplayName("UT-A02 商品不在 REVIEWING → 3007，状态不变")
    void nonReviewingItemIsRejectedWith3007() {
        for (String itemId : new String[]{"item_9002", "item_9004", "item_9005"}) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", itemId, "APPROVE", null),
                    ProdBusinessException.class);
            assertThat(failure).as("%s 不在 REVIEWING 时应 3007", itemId).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        }
        assertThat(fixture.items.row(9002L).getStatus()).isEqualTo("LISTED");
        assertThat(fixture.items.row(9004L).getStatus()).isEqualTo("DRAFT");
        assertThat(fixture.items.row(9005L).getStatus()).isEqualTo("FORCE_DELISTED");
        assertThat(fixture.evidence.count()).isZero();
    }

    @Test
    @DisplayName("角色 fail-closed：X-User-Role 缺失/空白/契约外 → 403 + 2002")
    void missingOrUnknownRoleIsRejectedWith2002() {
        for (String role : new String[]{null, "", "   "}) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.review(UNBOUND_ACCOUNT, role, "item_9001", "APPROVE", null),
                    ProdBusinessException.class);
            assertThat(failure).as("角色为 [%s] 时必须拒绝（不得失败放行）", role).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.FORBIDDEN);
        }

        ProdBusinessException consumerRole = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "CONSUMER", "item_9001", "APPROVE", null),
                ProdBusinessException.class);
        assertThat(consumerRole).isNotNull();
        assertThat(consumerRole.code()).isEqualTo(ErrorCode.FORBIDDEN);

        ProdBusinessException unknownRole = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "ADMIN", "item_9001", "APPROVE", null),
                ProdBusinessException.class);
        assertThat(unknownRole).isNotNull();
        assertThat(unknownRole.code()).isEqualTo(ErrorCode.FORBIDDEN);

        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");
        assertThat(fixture.evidence.count()).isZero();
    }

    @Test
    @DisplayName("越权 2002：供应商账号不得审核（即使角色合法）")
    void supplierAccountCannotReviewEvenWithPlatformRole() {
        ProdBusinessException supplierAccount = catchThrowableOfType(
                () -> flow.review(SUPPLIER_ACCOUNT, "OPERATOR", "item_9001", "APPROVE", null),
                ProdBusinessException.class);
        assertThat(supplierAccount).isNotNull();
        assertThat(supplierAccount.code()).isEqualTo(ErrorCode.FORBIDDEN);

        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");
        assertThat(fixture.evidence.count()).isZero();
    }

    @Test
    @DisplayName("角色大小写不敏感；OPERATOR / REGULATOR 均可")
    void platformRolesAreCaseInsensitive() {
        assertThat(flow.review(UNBOUND_ACCOUNT, "operator", "item_9001", "APPROVE", null).status())
                .isEqualTo("LISTED");
        assertThat(flow.review(UNBOUND_ACCOUNT, " regulator ", "item_9003", "APPROVE", null).status())
                .isEqualTo("LISTED");
    }

    @Test
    @DisplayName("动作非法/商品不存在 → 1002 / 3006")
    void invalidActionAndMissingItemAreRejected() {
        ProdBusinessException badAction = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", "PASS", null),
                ProdBusinessException.class);
        assertThat(badAction).isNotNull();
        assertThat(badAction.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException nullAction = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_9001", null, null),
                ProdBusinessException.class);
        assertThat(nullAction).isNotNull();
        assertThat(nullAction.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException missingItem = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "item_999999", "APPROVE", null),
                ProdBusinessException.class);
        assertThat(missingItem).isNotNull();
        assertThat(missingItem.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);

        ProdBusinessException badItemId = catchThrowableOfType(
                () -> flow.review(UNBOUND_ACCOUNT, "OPERATOR", "abc", "APPROVE", null),
                ProdBusinessException.class);
        assertThat(badItemId).isNotNull();
        assertThat(badItemId.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    @DisplayName("错误出口映射：1002→400、2002→403、3006→404、3007→422")
    void handlerMapsBusinessCodesToContractStatuses() {
        assertThat(mappedStatus(ErrorCode.PARAM_FORMAT)).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(mappedStatus(ErrorCode.FORBIDDEN)).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(mappedStatus(ErrorCode.OBJECT_NOT_FOUND)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(mappedStatus(ErrorCode.STATUS_NOT_ALLOWED)).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
    }

    private HttpStatus mappedStatus(int code) {
        ResponseEntity<Envelope<Object>> response =
                handler.handleBusiness(new ProdBusinessException(code, "test"), new MockHttpServletRequest());
        return HttpStatus.valueOf(response.getStatusCode().value());
    }
}