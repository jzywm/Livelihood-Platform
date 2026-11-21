package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.entity.CreditScore;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link ScoreQueryService} 单测（CRED-12）：三种主体号形态解析 + 主体不存在 3006 + 两维口径。
 */
class ScoreQueryServiceTest {

    private ScoreTestSupport.FakeCreditScoreDao creditScoreDao;
    private ScoreQueryService service;

    @BeforeEach
    void setUp() {
        creditScoreDao = new ScoreTestSupport.FakeCreditScoreDao();
        service = new ScoreQueryService(creditScoreDao);
    }

    @Test
    @DisplayName("m_ 前缀 → 按 MERCHANT 主体定位，对外主体号仍带 m_ 前缀")
    void resolvesMerchantPrefix() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 11L, "90"));

        CreditScoreSummary summary = service.query("m_11");

        assertThat(summary.subjectType()).isEqualTo("MERCHANT");
        assertThat(summary.subjectId()).isEqualTo("m_11");
        assertThat(summary.score()).isEqualByComparingTo("90");
        assertThat(summary.updatedAt()).isEqualTo("2026-11-20T02:30:00Z");
    }

    @Test
    @DisplayName("p_ 前缀 → 按 PERSON 主体定位，对外主体号仍带 p_ 前缀")
    void resolvesPersonPrefix() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 21L, "66"));

        CreditScoreSummary summary = service.query("p_21");

        assertThat(summary.subjectType()).isEqualTo("PERSON");
        assertThat(summary.subjectId()).isEqualTo("p_21");
        assertThat(summary.score()).isEqualByComparingTo("66");
    }

    @Test
    @DisplayName("纯数字 → 按 credit_score.subject_type 的实际行定位（不看前缀猜测）")
    void resolvesBareNumberByActualRow() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 31L, "77"));

        CreditScoreSummary summary = service.query("31");

        assertThat(summary.subjectType()).isEqualTo("PERSON");
        assertThat(summary.subjectId()).isEqualTo("p_31");
    }

    @Test
    @DisplayName("纯数字也可定位供应商行（SUPPLIER 裸号输出，不加前缀）")
    void resolvesSupplierByActualRow() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("SUPPLIER", 41L, "88"));

        CreditScoreSummary summary = service.query("41");

        assertThat(summary.subjectType()).isEqualTo("SUPPLIER");
        assertThat(summary.subjectId()).isEqualTo("41");
    }

    @Test
    @DisplayName("dims：恰好两项、权重和 1，且分数取当前总分（design D7 首次建行口径）")
    void returnsTwoDimensionsWithWeightSumOne() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 51L, "90"));

        CreditScoreSummary summary = service.query("m_51");

        assertThat(summary.dims()).hasSize(2);
        assertThat(summary.dims().get(0).name()).isEqualTo(ScoreDimPolicy.BASIC_COMPLIANCE);
        assertThat(summary.dims().get(1).name()).isEqualTo(ScoreDimPolicy.BUSINESS_CONDUCT);
        assertThat(summary.dims().stream()
                .map(dim -> dim.weight())
                .reduce(BigDecimal.ZERO, BigDecimal::add))
                .isEqualByComparingTo(BigDecimal.ONE);
    }

    @Test
    @DisplayName("dims 为空（尚未写入）→ 按两维兜底，不返回空数组")
    void fallsBackToTwoDimensionsWhenDimsMissing() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 52L, "70");
        row.setDims(null);
        creditScoreDao.put(row);

        assertThat(service.query("m_52").dims()).hasSize(2);
    }

    @Test
    @DisplayName("主体不存在 → 3006（含带前缀与纯数字两种查法）")
    void missingSubjectReturns3006() {
        assertThatThrownBy(() -> service.query("m_999"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
        assertThatThrownBy(() -> service.query("999"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("前缀与库内类型不一致 → 3006（m_ 只查 MERCHANT，不偷看 PERSON 行）")
    void prefixMustMatchSubjectType() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 61L, "80"));

        assertThatThrownBy(() -> service.query("m_61"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("主体号非法（未知前缀/非数字）→ 1002")
    void invalidSubjectNoReturns1002() {
        assertThatThrownBy(() -> service.query("s_1"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThatThrownBy(() -> service.query("abc"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }

    @Test
    @DisplayName("dims JSON 损坏 → 5001（不静默丢字段）")
    void corruptedDimsReturns5001() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 71L, "90");
        row.setDims("oops");
        creditScoreDao.put(row);

        assertThatThrownBy(() -> service.query("m_71"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.DB_ERROR));
    }
}