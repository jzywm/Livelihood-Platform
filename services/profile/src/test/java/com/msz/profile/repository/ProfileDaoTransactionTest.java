package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.profile.pojo.entity.ProfileAudit;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.3 验收（design D5「审计与状态变更同事务写入」）：{@link ProfileDao#inTransaction} /
 * {@link ProfileDao#runInTransaction} 在同一个 {@link SqlSession} 内执行三表写操作、只在末尾提交；
 * 事务体抛异常时不提交（close 即回滚），不留「操作成功但无审计」的半成品。
 *
 * <p>用 Mockito 伪造 {@link SqlSessionFactory} / {@link SqlSession}，不需要真实 MySQL。</p>
 */
class ProfileDaoTransactionTest {

    private SqlSession session;
    private ProfileMapper profileMapper;
    private ProfileAuthMapper authMapper;
    private ProfileAuditMapper auditMapper;
    private ProfileDao dao;

    @BeforeEach
    void setUp() {
        session = mock(SqlSession.class);
        profileMapper = mock(ProfileMapper.class);
        authMapper = mock(ProfileAuthMapper.class);
        auditMapper = mock(ProfileAuditMapper.class);
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        when(factory.openSession()).thenReturn(session);
        when(session.getMapper(ProfileMapper.class)).thenReturn(profileMapper);
        when(session.getMapper(ProfileAuthMapper.class)).thenReturn(authMapper);
        when(session.getMapper(ProfileAuditMapper.class)).thenReturn(auditMapper);
        dao = new ProfileDao(factory);
    }

    @Test
    @DisplayName("同一事务内更新画像状态 + 写审计：只开 1 个 session、只 commit 1 次、最后关闭")
    void statusChangeAndAuditShareOneTransaction() {
        ProfileAudit audit = new ProfileAudit();
        audit.setAuditId(1L);

        dao.runInTransaction(mappers -> {
            mappers.profile().updateAuthStatus(100L, "DISABLED", null);
            mappers.audit().insert(audit);
        });

        verify(session, times(1)).getMapper(ProfileMapper.class);
        verify(session, times(1)).getMapper(ProfileAuditMapper.class);
        verify(profileMapper, times(1)).updateAuthStatus(100L, "DISABLED", null);
        verify(auditMapper, times(1)).insert(audit);
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("事务体抛异常 → 不 commit（close 回滚），异常原样上抛")
    void failingTransactionNeverCommits() {
        assertThatThrownBy(() -> dao.inTransaction(mappers -> {
            mappers.audit().insert(new ProfileAudit());
            throw new IllegalStateException("boom");
        }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("boom");

        verify(session, never()).commit();
        verify(session, times(1)).close();
        verify(auditMapper, times(1)).insert(any(ProfileAudit.class));
    }

    @Test
    @DisplayName("inTransaction 返回事务体结果（调用方可带回写入后的对象）")
    void inTransactionReturnsWorkResult() {
        String result = dao.inTransaction(mappers -> "done");

        assertThat(result).isEqualTo("done");
        verify(session, times(1)).commit();
    }
}