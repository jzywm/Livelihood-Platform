package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantReviewResult;
import com.msz.cred.pojo.dto.MerchantReviewRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * CRED-10 商户核验审核（{@link MerchantReviewService}）单测。
 *
 * <p>覆盖：APPROVE/REJECT 两条成功路径、REJECT reason 缺失/超长 → 1002、action 非法 → 1002、
 * 商户不存在 → 3006、非 PENDING → 3007、并发两请求仅一次生效（条件更新第二发 0 行 → 3007）。</p>
 */
class MerchantReviewServiceTest {

    private static final long MERCHANT_ID = 9001L;
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);

    private MerchantDao merchantDao;
    private MerchantReviewService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        service = new MerchantReviewService(merchantDao);
    }

    private static Merchant merchant(String auditStatus) {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(MERCHANT_ID);
        merchant.setAccountId(1001L);
        merchant.setName("张*饭馆");
        merchant.setCategory("餐饮");
        merchant.setAuditStatus(auditStatus);
        return merchant;
    }

    @Test
    @DisplayName("APPROVE：PENDING → APPROVED，回 m_ 商户号 + APPROVED + reviewedAt，条件更新期望 PENDING")
    void approveTransitionsPendingToApproved() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("PENDING"));

        MerchantReviewResult result = service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", null), NOW);

        assertThat(result.merchantId()).isEqualTo("m_9001");
        assertThat(result.auditStatus()).isEqualTo("APPROVED");
        assertThat(result.reviewedAt()).isEqualTo(NOW);
        verify(merchantDao).updateAuditStatus(MERCHANT_ID, "PENDING", "APPROVED", NOW);
    }

    @Test
    @DisplayName("REJECT 带 reason：PENDING → REJECTED；action 去空白大小写不敏感")
    void rejectWithReasonTransitionsToRejected() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("PENDING"));

        MerchantReviewResult result = service.review(
                MERCHANT_ID, new MerchantReviewRequest("  reject ", "  证照不清晰  "), NOW);

        assertThat(result.merchantId()).isEqualTo("m_9001");
        assertThat(result.auditStatus()).isEqualTo("REJECTED");
        verify(merchantDao).updateAuditStatus(MERCHANT_ID, "PENDING", "REJECTED", NOW);
    }

    @Test
    @DisplayName("APPROVE 时忽略 reason（即使超长也不校验、不落库）")
    void approveIgnoresReason() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("PENDING"));

        MerchantReviewResult result = service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", "x".repeat(300)), NOW);

        assertThat(result.auditStatus()).isEqualTo("APPROVED");
        verify(merchantDao).updateAuditStatus(MERCHANT_ID, "PENDING", "APPROVED", NOW);
    }

    @Test
    @DisplayName("REJECT 缺 reason / 纯空白 / 超 255 字 → 1002，不查库不更新")
    void rejectReasonMissingOrTooLongRejectedWith1002() {
        for (String bad : new String[] {null, "", "   ", "x".repeat(256)}) {
            assertThatThrownBy(() -> service.review(
                    MERCHANT_ID, new MerchantReviewRequest("REJECT", bad), NOW))
                    .isInstanceOf(CredBusinessException.class)
                    .extracting(e -> ((CredBusinessException) e).code())
                    .isEqualTo(ErrorCode.PARAM_FORMAT);
        }
        verify(merchantDao, never()).selectById(anyLong());
        verify(merchantDao, never()).updateAuditStatus(anyLong(), anyString(), anyString(), any());
    }

    @Test
    @DisplayName("REJECT reason 恰好 255 字 → 通过")
    void rejectReasonExactMaxLengthAccepted() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("PENDING"));

        MerchantReviewResult result = service.review(
                MERCHANT_ID, new MerchantReviewRequest("REJECT", "x".repeat(255)), NOW);

        assertThat(result.auditStatus()).isEqualTo("REJECTED");
        verify(merchantDao).updateAuditStatus(MERCHANT_ID, "PENDING", "REJECTED", NOW);
    }

    @Test
    @DisplayName("action 缺失/空白/非法值 → 1002，不查库不更新")
    void invalidActionRejectedWith1002() {
        for (String bad : new String[] {null, "", "  ", "DELETE"}) {
            assertThatThrownBy(() -> service.review(
                    MERCHANT_ID, new MerchantReviewRequest(bad, "理由"), NOW))
                    .isInstanceOf(CredBusinessException.class)
                    .extracting(e -> ((CredBusinessException) e).code())
                    .isEqualTo(ErrorCode.PARAM_FORMAT);
        }
        assertThatThrownBy(() -> service.review(MERCHANT_ID, null, NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_FORMAT);
        verify(merchantDao, never()).selectById(anyLong());
        verify(merchantDao, never()).updateAuditStatus(anyLong(), anyString(), anyString(), any());
    }

    @Test
    @DisplayName("商户不存在 → 3006，不调用条件更新")
    void missingMerchantRejectedWith3006() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(null);

        assertThatThrownBy(() -> service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        verify(merchantDao, never()).updateAuditStatus(anyLong(), anyString(), anyString(), any());
    }

    @Test
    @DisplayName("当前非 PENDING（已 APPROVED/REJECTED）→ 3007，不调用条件更新")
    void nonPendingMerchantRejectedWith3007() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("APPROVED"));

        assertThatThrownBy(() -> service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        verify(merchantDao, never()).updateAuditStatus(anyLong(), anyString(), anyString(), any());
    }

    @Test
    @DisplayName("并发两请求：都读到 PENDING，第二个条件更新 0 行 → 3007，仅一次生效")
    void concurrentSecondRequestFailsWith3007OnlyOnceEffective() {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant("PENDING"));
        doNothing().doThrow(new CredBusinessException(
                        ErrorCode.STATUS_NOT_ALLOWED, "商户核验状态已变更，本次迁移不成立（3007）"))
                .when(merchantDao)
                .updateAuditStatus(eq(MERCHANT_ID), eq("PENDING"), eq("APPROVED"), eq(NOW));

        MerchantReviewResult first = service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", null), NOW);
        assertThat(first.auditStatus()).isEqualTo("APPROVED");

        assertThatThrownBy(() -> service.review(
                MERCHANT_ID, new MerchantReviewRequest("APPROVE", null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);

        // 两个请求都通过了存在性/预检，最终只有第一个更新命中行；第二个在条件更新处失败
        verify(merchantDao, times(2)).selectById(MERCHANT_ID);
        verify(merchantDao, times(2))
                .updateAuditStatus(MERCHANT_ID, "PENDING", "APPROVED", NOW);
    }
}
