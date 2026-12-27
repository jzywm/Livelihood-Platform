package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.CreditScore;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link CreditScoreDao} 单测：评分事件 / 供应商回写单 session 一次 commit；
 * 版本锁 0 行且主体已存在 → 3007，不 commit。
 */
class CreditScoreDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private CreditScoreMapper scoreMapper;
    private MerchantArchiveMapper archiveMapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        scoreMapper = mock(CreditScoreMapper.class);
        archiveMapper = mock(MerchantArchiveMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(sessionFactory.openSession(true)).thenReturn(session);
        when(session.getMapper(CreditScoreMapper.class)).thenReturn(scoreMapper);
        when(session.getMapper(MerchantArchiveMapper.class)).thenReturn(archiveMapper);
    }

    @Test
    @DisplayName("评分事件（MERCHANT，expectedVersion=3 命中）→ updateWithVersion 后刷新档案快照，只 commit 一次")
    void merchantEventWithVersionLockRefreshesArchiveAndCommitsOnce() {
        when(scoreMapper.updateWithVersion(any(), eq(3))).thenReturn(1);

        new CreditScoreDao(sessionFactory).saveScore(score("MERCHANT", 88), 3);

        verify(scoreMapper).updateWithVersion(any(), eq(3));
        verify(scoreMapper, never()).upsert(any());
        verify(archiveMapper).updateCreditScore(eq(1L), any(BigDecimal.class), any());
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("版本锁未命中且主体已存在（0 行）→ 3007，不刷新档案、不 commit")
    void staleVersionTranslatesTo3007WithoutCommit() {
        when(scoreMapper.updateWithVersion(any(), eq(3))).thenReturn(0);
        when(scoreMapper.selectBySubject("MERCHANT", 1L)).thenReturn(score("MERCHANT", 88));

        assertThatThrownBy(() -> new CreditScoreDao(sessionFactory).saveScore(score("MERCHANT", 88), 3))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3007));

        verify(scoreMapper, never()).upsert(any());
        verify(archiveMapper, never()).updateCreditScore(anyLong(), any(), any());
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("版本锁未命中但主体不存在（首次事件）→ 退化为 upsert 并 commit")
    void firstEventFallsBackToUpsertAndCommits() {
        when(scoreMapper.updateWithVersion(any(), eq(0))).thenReturn(0);
        when(scoreMapper.selectBySubject("MERCHANT", 1L)).thenReturn(null);

        new CreditScoreDao(sessionFactory).saveScore(score("MERCHANT", 88), 0);

        verify(scoreMapper).upsert(any());
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("供应商回写（expectedVersion=null）→ upsert 覆盖，不刷新商户档案（SUPPLIER 无档案行），commit 一次")
    void supplierWriteBackUpsertsWithoutArchiveRefresh() {
        when(scoreMapper.upsert(any())).thenReturn(2);

        new CreditScoreDao(sessionFactory).saveScore(score("SUPPLIER", 91), null);

        verify(scoreMapper).upsert(any());
        verify(archiveMapper, never()).updateCreditScore(anyLong(), any(), any());
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("写入抛异常 → 不 commit")
    void writeFailureDoesNotCommit() {
        when(scoreMapper.upsert(any())).thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> new CreditScoreDao(sessionFactory).saveScore(score("SUPPLIER", 91), null))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("读分值 / 读阈值候选各自一 session 一次 commit")
    void readsOpenOneSessionEach() {
        CreditScore expected = score("MERCHANT", 88);
        when(scoreMapper.selectBySubject("MERCHANT", 1L)).thenReturn(expected);
        when(scoreMapper.selectByScoreBands(any(), any())).thenReturn(List.of(expected));

        CreditScoreDao dao = new CreditScoreDao(sessionFactory);
        assertThat(dao.select("MERCHANT", 1L)).isSameAs(expected);
        assertThat(dao.selectByScoreBands(new BigDecimal("85"), new BigDecimal("60")))
                .containsExactly(expected);

        verify(sessionFactory, times(2)).openSession(true);
        verify(session, never()).commit();
    }

    private static CreditScore score(String subjectType, int value) {
        CreditScore score = new CreditScore();
        score.setSubjectType(subjectType);
        score.setSubjectId(1L);
        score.setScore(new BigDecimal(value));
        score.setDims("[{\"name\":\"基础合规\",\"weight\":0.6,\"score\":" + value + "}]");
        score.setDeductions("[]");
        score.setVersion(3);
        score.setUpdatedSource("TRACE");
        score.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return score;
    }
}
