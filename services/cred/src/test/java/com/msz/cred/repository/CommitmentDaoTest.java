package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.Commitment;
import java.time.LocalDateTime;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** {@link CommitmentDao} 单测：状态锁 0 行 → 3007；标注/撤销均单 session 一次 commit。 */
class CommitmentDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private CommitmentMapper mapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        mapper = mock(CommitmentMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(CommitmentMapper.class)).thenReturn(mapper);
    }

    @Test
    @DisplayName("首次标注（expectedStatus=null）走 insert，commit 一次")
    void firstCommitmentInsertsAndCommitsOnce() {
        when(mapper.insert(any())).thenReturn(1);

        new CommitmentDao(sessionFactory).save(commitment("COMMITTED", null), null);

        verify(mapper, times(1)).insert(any());
        verify(mapper, never()).updateStatus(anyLong(), anyString(), anyString(), any(), any());
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("撤销（expectedStatus=COMMITTED）走状态锁 UPDATE，commit 一次")
    void revokeUsesStatusLockAndCommitsOnce() {
        when(mapper.updateStatus(anyLong(), anyString(), anyString(), any(), any())).thenReturn(1);

        new CommitmentDao(sessionFactory).save(commitment("REVOKED", "商户停业"), "COMMITTED");

        verify(mapper).updateStatus(1L, "COMMITTED", "REVOKED", "商户停业",
                LocalDateTime.of(2026, 1, 1, 0, 0));
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("状态锁未命中（0 行）→ 3007，不 commit")
    void staleStateTranslatesTo3007WithoutCommit() {
        when(mapper.updateStatus(anyLong(), anyString(), anyString(), any(), any())).thenReturn(0);

        assertThatThrownBy(() -> new CommitmentDao(sessionFactory)
                .save(commitment("REVOKED", "商户停业"), "COMMITTED"))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3007));

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("写入抛异常 → 不 commit")
    void insertFailureDoesNotCommit() {
        when(mapper.insert(any())).thenThrow(new IllegalStateException("fk missing"));

        assertThatThrownBy(() -> new CommitmentDao(sessionFactory)
                .save(commitment("COMMITTED", null), null))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("按商户读承诺：一 session 一次 commit")
    void selectCommitsOnce() {
        Commitment expected = commitment("COMMITTED", null);
        when(mapper.selectByMerchantId(1L)).thenReturn(expected);

        assertThat(new CommitmentDao(sessionFactory).selectByMerchantId(1L)).isSameAs(expected);
        verify(session, times(1)).commit();
    }

    private static Commitment commitment(String status, String reason) {
        Commitment commitment = new Commitment();
        commitment.setMerchantId(1L);
        commitment.setCommitType("未成年人禁入");
        commitment.setStatus(status);
        commitment.setReason(reason);
        commitment.setCommittedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        commitment.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return commitment;
    }
}