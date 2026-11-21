package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.ScoreDeductionItem;
import com.msz.cred.pojo.bo.ScoreEventResult;
import com.msz.cred.pojo.dto.ScoreEventRequest;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.repository.CreditScoreDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * {@link ScoreEventService} 单测（任务 6.2，design D7）。
 *
 * <p>不依赖真实 MySQL / Redis：DAO 用 Mockito，幂等存储用进程内 {@link InMemoryIdempotencyStore}。
 * 重点覆盖——首次生效（分数/版本/来源/时间）、同 {@code source + bizId} 只写一次、上下界夹紧、
 * 正分不追加扣分、负分追加 {@code {reason, points, at, appealable}}、{@code dims} 不随事件重算、
 * 首次建行按 0.6/0.4 两维写入。</p>
 */
class ScoreEventServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 21, 12, 0);

    /** {@link ScoreTimes#isoInstant} 对 {@link #NOW} 的固定输出（Asia/Shanghai → UTC）。 */
    private static final String NOW_INSTANT = "2026-11-21T04:00:00Z";

    private CreditScoreDao creditScoreDao;
    private ScoreEventService service;

    @BeforeEach
    void setUp() {
        creditScoreDao = mock(CreditScoreDao.class);
        service = new ScoreEventService(creditScoreDao,
                new IdempotencyExecutor(new InMemoryIdempotencyStore()));
    }

    @Test
    @DisplayName("首次生效：70 + 10 → 80，version+1，updated_source=source，updated_at 刷新")
    void firstEventAppliesScoreVersionSourceAndTime() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5001L, "70");
        row.setVersion(3);
        row.setUpdatedSource("OLD");
        when(creditScoreDao.select("MERCHANT", 5001L)).thenReturn(row);

        ScoreEventResult result = service.report(
                request("m_5001", "MERCHANT", "TRADE_REVIEW", "10", "TRADE", "BIZ-1"), NOW);

        assertThat(result.subjectId()).isEqualTo("m_5001");
        assertThat(result.subjectType()).isEqualTo("MERCHANT");
        assertThat(result.score()).isEqualByComparingTo("80");
        assertThat(result.version()).isEqualTo(4);
        assertThat(result.updatedAt()).isEqualTo(NOW_INSTANT);

        CreditScore saved = captureSaved(3);
        assertThat(saved.getScore()).isEqualByComparingTo("80");
        assertThat(saved.getVersion()).isEqualTo(4);
        assertThat(saved.getUpdatedSource()).isEqualTo("TRADE");
        assertThat(saved.getUpdatedAt()).isEqualTo(NOW);
        assertThat(saved.getDims()).as("dims 不随事件重算").isEqualTo(row.getDims());
    }

    @Test
    @DisplayName("重复 bizId 只生效一次：两次同键只读一次、只写一次，第二次返回首次快照")
    void repeatedBizIdAppliesOnlyOnce() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5002L, "70");
        row.setVersion(1);
        when(creditScoreDao.select("MERCHANT", 5002L)).thenReturn(row);
        ScoreEventRequest request =
                request("m_5002", "MERCHANT", "TRADE_REVIEW", "10", "TRADE", "BIZ-2");

        ScoreEventResult first = service.report(request, NOW);
        ScoreEventResult second = service.report(request, NOW);

        assertThat(second.subjectId()).isEqualTo(first.subjectId());
        assertThat(second.score()).isEqualByComparingTo(first.score());
        assertThat(second.version()).isEqualTo(first.version());
        assertThat(second.updatedAt()).isEqualTo(first.updatedAt());
        verify(creditScoreDao, times(1)).select("MERCHANT", 5002L);
        verify(creditScoreDao, times(1)).saveScore(any(), any());
    }

    @Test
    @DisplayName("下界夹紧：5 + (-20) → 0（扣分仍按事件原值记录）")
    void clampsToLowerBound() {
        CreditScore row = ScoreTestSupport.scoreRow("PERSON", 9001L, "5");
        row.setVersion(1);
        when(creditScoreDao.select("PERSON", 9001L)).thenReturn(row);

        ScoreEventResult result = service.report(
                request("p_9001", "PERSON", "COMPLAINT_RESOLVED", "-20", "TICKET", "BIZ-3"), NOW);

        assertThat(result.score()).isEqualByComparingTo("0");
        assertThat(captureSaved(1).getScore()).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("上界夹紧：95 + 20 → 100")
    void clampsToUpperBound() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5003L, "95");
        row.setVersion(1);
        when(creditScoreDao.select("MERCHANT", 5003L)).thenReturn(row);

        ScoreEventResult result = service.report(
                request("m_5003", "MERCHANT", "VISION_VERDICT", "20", "AICORE", "BIZ-4"), NOW);

        assertThat(result.score()).isEqualByComparingTo("100");
        assertThat(captureSaved(1).getScore()).isEqualByComparingTo("100");
    }

    @Test
    @DisplayName("正分不追加 deductions：既有扣分明细原样保留")
    void positivePointsDoNotAppendDeduction() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5004L, "60");
        row.setVersion(1);
        String existing = "[{\"reason\":\"旧扣分\",\"points\":-2,"
                + "\"at\":\"2026-01-10T09:00:00Z\",\"appealable\":true}]";
        row.setDeductions(existing);
        when(creditScoreDao.select("MERCHANT", 5004L)).thenReturn(row);

        service.report(request("m_5004", "MERCHANT", "TRADE_REVIEW", "5", "TRADE", "BIZ-5"), NOW);

        assertThat(captureSaved(1).getDeductions()).isEqualTo(existing);
    }

    @Test
    @DisplayName("零分不追加 deductions，但 version/updated_at 仍刷新")
    void zeroPointsDoNotAppendDeduction() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5005L, "60");
        row.setVersion(2);
        String existing = "[{\"reason\":\"旧扣分\",\"points\":-2,"
                + "\"at\":\"2026-01-10T09:00:00Z\",\"appealable\":true}]";
        row.setDeductions(existing);
        when(creditScoreDao.select("MERCHANT", 5005L)).thenReturn(row);

        ScoreEventResult result = service.report(
                request("m_5005", "MERCHANT", "TRADE_REVIEW", "0", "TRADE", "BIZ-6"), NOW);

        assertThat(result.score()).isEqualByComparingTo("60");
        assertThat(result.version()).isEqualTo(3);
        assertThat(captureSaved(2).getDeductions()).isEqualTo(existing);
    }

    @Test
    @DisplayName("负分追加一条 {reason: eventType, points, at, appealable: true}，既有条目保留")
    void negativePointsAppendDeduction() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5006L, "60");
        row.setVersion(1);
        row.setDeductions("[{\"reason\":\"旧扣分\",\"points\":-2,"
                + "\"at\":\"2026-01-10T09:00:00Z\",\"appealable\":true}]");
        when(creditScoreDao.select("MERCHANT", 5006L)).thenReturn(row);

        service.report(request("m_5006", "MERCHANT", "COMPLAINT_RESOLVED", "-3", "TICKET", "BIZ-7"),
                NOW);

        String json = captureSaved(1).getDeductions();
        List<ScoreDeductionItem> deductions = CreditScoreSummaryFactory.deductions(json);
        assertThat(deductions).hasSize(2);
        assertThat(deductions.get(0).reason()).isEqualTo("旧扣分");
        ScoreDeductionItem appended = deductions.get(1);
        assertThat(appended.reason()).isEqualTo("COMPLAINT_RESOLVED");
        assertThat(appended.points()).isEqualByComparingTo("-3");
        assertThat(appended.at()).isEqualTo(NOW_INSTANT);
        assertThat(appended.appealable()).isTrue();
        assertThat(json).contains("\"reason\"", "\"points\"", "\"at\"", "\"appealable\"");
    }

    @Test
    @DisplayName("dims 不随事件重算：事件前后 JSON 字符串完全一致")
    void dimsJsonIsNotRecomputedByEvent() {
        String dims = "[{\"name\":\"基础合规\",\"weight\":0.6,\"score\":91},"
                + "{\"name\":\"经营行为\",\"weight\":0.4,\"score\":91}]";
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5007L, "70", dims);
        row.setVersion(1);
        when(creditScoreDao.select("MERCHANT", 5007L)).thenReturn(row);

        service.report(request("m_5007", "MERCHANT", "TRADE_REVIEW", "10", "TRADE", "BIZ-8"), NOW);

        assertThat(captureSaved(1).getDims()).isEqualTo(dims);
    }

    @Test
    @DisplayName("首次建行：按 ScoreDimPolicy 写入 0.6/0.4 两维（分数取当前总分），version=1")
    void firstInsertSeedsTwoDimsFromPolicy() {
        when(creditScoreDao.select("PERSON", 9002L)).thenReturn(null);

        ScoreEventResult result = service.report(
                request("p_9002", "PERSON", "LABOR_REVIEW", "10", "EMP", "BIZ-9"), NOW);

        assertThat(result.subjectId()).isEqualTo("p_9002");
        assertThat(result.score()).isEqualByComparingTo("10");
        assertThat(result.version()).isEqualTo(1);

        CreditScore saved = captureSaved(0);
        assertThat(saved.getVersion()).isEqualTo(1);
        assertThat(saved.getDims()).isEqualTo(ScoreDimPolicy.defaultDimsJson(new BigDecimal("10")));
        assertThat(ScoreDimPolicy.parseDims(saved.getDims())).hasSize(2);
        assertThat(saved.getDeductions()).isEqualTo("[]");
        assertThat(saved.isTrusted()).isFalse();
        assertThat(saved.getUpdatedSource()).isEqualTo("EMP");
    }

    @Test
    @DisplayName("必填缺失：source 空白 → 1001，且不读库、不写库")
    void missingSourceIsRejectedBeforeDao() {
        assertThatThrownBy(() -> service.report(
                request("m_1", "MERCHANT", "TRADE_REVIEW", "10", " ", "BIZ-X"), NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
        verifyNoInteractions(creditScoreDao);
    }

    @Test
    @DisplayName("points 缺失 → 1001")
    void missingPointsIsRejected() {
        assertThatThrownBy(() -> service.report(
                new ScoreEventRequest("m_1", "MERCHANT", "TRADE_REVIEW", null, "TRADE", "BIZ-X"),
                NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
        verifyNoInteractions(creditScoreDao);
    }

    @Test
    @DisplayName("请求体为 null → 1001")
    void nullRequestIsRejected() {
        assertThatThrownBy(() -> service.report(null, NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
        verifyNoInteractions(creditScoreDao);
    }

    @Test
    @DisplayName("subjectType 非法 → 1002；subjectId 非十进制 → 1002")
    void invalidSubjectTypeOrIdIsRejected() {
        assertThatThrownBy(() -> service.report(
                request("m_1", "GOD", "TRADE_REVIEW", "1", "TRADE", "BIZ-Y"), NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThatThrownBy(() -> service.report(
                request("not-a-number", "MERCHANT", "TRADE_REVIEW", "1", "TRADE", "BIZ-Y"), NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
        verifyNoInteractions(creditScoreDao);
    }

    @Test
    @DisplayName("既有 deductions 不是 JSON 数组 → 5001（负分追加时）")
    void corruptedDeductionsIsRejected() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 5008L, "60");
        row.setVersion(1);
        row.setDeductions("not-an-array");
        when(creditScoreDao.select("MERCHANT", 5008L)).thenReturn(row);

        assertThatThrownBy(() -> service.report(
                request("m_5008", "MERCHANT", "COMPLAINT_RESOLVED", "-1", "TICKET", "BIZ-Z"),
                NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.DB_ERROR));
    }

    private CreditScore captureSaved(int expectedVersion) {
        ArgumentCaptor<CreditScore> captor = ArgumentCaptor.forClass(CreditScore.class);
        verify(creditScoreDao).saveScore(captor.capture(), eq(expectedVersion));
        return captor.getValue();
    }

    private static ScoreEventRequest request(String subjectId, String subjectType, String eventType,
                                             String points, String source, String bizId) {
        return new ScoreEventRequest(subjectId, subjectType, eventType,
                points == null ? null : new BigDecimal(points), source, bizId);
    }

    /**
     * 进程内幂等存储替身（测试不得依赖真实 Redis）：语义与 {@code RedisIdempotencyStore} 一致——
     * 首次 {@code claim} 成功、重复失败、回填只首次生效、{@code release} 后可重试。
     */
    private static final class InMemoryIdempotencyStore implements IdempotencyStore {

        private final Map<String, IdempotencyRecord> records = new ConcurrentHashMap<>();

        @Override
        public boolean claim(IdempotencyRecord record, long ttlSeconds) {
            return records.putIfAbsent(record.idempotencyKey(), record) == null;
        }

        @Override
        public void complete(IdempotencyRecord record, long ttlSeconds) {
            records.compute(record.idempotencyKey(), (key, current) ->
                    current == null || current.isPending() ? record : current);
        }

        @Override
        public IdempotencyRecord find(String idempotencyKey) {
            return records.get(idempotencyKey);
        }

        @Override
        public void release(String idempotencyKey) {
            records.remove(idempotencyKey);
        }
    }
}