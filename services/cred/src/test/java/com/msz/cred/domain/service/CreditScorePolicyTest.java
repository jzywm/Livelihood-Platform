package com.msz.cred.domain.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.ListType;
import com.msz.cred.domain.support.CredBusinessException;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * {@link CreditScorePolicy} 边界：夹紧 {@code -1 → 0}、{@code 101 → 100}；榜单阈值 84.99 / 85 / 59.99 / 60
 * （design D8：≥85 红、<60 黑、其余落榜）。
 */
class CreditScorePolicyTest {

    @Test
    void clampsNegativeScoreToZero() {
        assertThat(CreditScorePolicy.clamp(new BigDecimal("-1"))).isEqualByComparingTo("0");
    }

    @Test
    void clampsScoreAboveHundredToOneHundred() {
        assertThat(CreditScorePolicy.clamp(new BigDecimal("101"))).isEqualByComparingTo("100");
    }

    @Test
    void keepsInRangeScoreUnchanged() {
        assertThat(CreditScorePolicy.clamp(new BigDecimal("84.99"))).isEqualByComparingTo("84.99");
        assertThat(CreditScorePolicy.clamp(BigDecimal.ZERO)).isEqualByComparingTo("0");
        assertThat(CreditScorePolicy.clamp(new BigDecimal("100"))).isEqualByComparingTo("100");
    }

    @Test
    void rejectsNullScoreForClamp() {
        assertThatThrownBy(() -> CreditScorePolicy.clamp(null))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
    }

    @Test
    void eightyFourPointNineNineIsNotRed() {
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("84.99"))).isEmpty();
    }

    @Test
    void eightyFiveIsRed() {
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("85"))).contains(ListType.RED);
    }

    @Test
    void fiftyNinePointNineNineIsBlack() {
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("59.99"))).contains(ListType.BLACK);
    }

    @Test
    void scenarioScoreNinetyIsRed() {
        // spec「阈值驱动上榜」：信用分 90 → 红榜。
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("90"))).contains(ListType.RED);
    }

    @Test
    void scenarioScoreFiftyFiveIsBlack() {
        // spec「低分主体进黑榜」：信用分 55 → 黑榜。
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("55"))).contains(ListType.BLACK);
    }

    @Test
    void sixtyIsNeitherRedNorBlack() {
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("60"))).isEmpty();
    }

    @Test
    void eightyFourPointNineNineIsNotBlackEither() {
        // 84.99 落在 [60,85) 区间：既不是红榜也不是黑榜（落榜）。
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("84.99"))).isEmpty();
    }

    @Test
    void lowestScoreIsBlackAndHighestIsRed() {
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("0"))).contains(ListType.BLACK);
        assertThat(CreditScorePolicy.listTypeOf(new BigDecimal("100"))).contains(ListType.RED);
    }

    @Test
    void rejectsNullScoreForListType() {
        assertThatThrownBy(() -> CreditScorePolicy.listTypeOf(null))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
    }

    @Test
    void thresholdsMatchTheDatedDecision() {
        assertThat(CreditScorePolicy.MIN_SCORE).isEqualByComparingTo("0");
        assertThat(CreditScorePolicy.MAX_SCORE).isEqualByComparingTo("100");
        assertThat(CreditScorePolicy.RED_THRESHOLD).isEqualByComparingTo("85");
        assertThat(CreditScorePolicy.BLACK_THRESHOLD).isEqualByComparingTo("60");
    }
}