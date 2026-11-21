package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.pojo.entity.MerchantArchive;
import java.math.BigDecimal;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** {@link MerchantArchiveDao} 单测：读用例每方法一 session（任务 1.6）。 */
class MerchantArchiveDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private MerchantArchiveMapper mapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        mapper = mock(MerchantArchiveMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(MerchantArchiveMapper.class)).thenReturn(mapper);
    }

    @Test
    @DisplayName("selectById：一 session 一次 commit")
    void selectByIdOpensOneSessionAndCommits() {
        MerchantArchive expected = new MerchantArchive();
        expected.setMerchantId(1L);
        when(mapper.selectById(1L)).thenReturn(expected);

        assertThat(new MerchantArchiveDao(sessionFactory).selectById(1L)).isSameAs(expected);
        verify(sessionFactory, times(1)).openSession();
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("selectPage：筛选参数原样下传，一 session 一次 commit")
    void selectPagePassesFiltersAndCommitsOnce() {
        List<MerchantArchive> expected = List.of(new MerchantArchive());
        when(mapper.selectPage(eq("餐饮"), eq("%饭馆%"), any(BigDecimal.class), eq(0), eq(10)))
                .thenReturn(expected);

        List<MerchantArchive> actual = new MerchantArchiveDao(sessionFactory)
                .selectPage("餐饮", "%饭馆%", new BigDecimal("85"), 0, 10);

        assertThat(actual).isSameAs(expected);
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("count：一 session 一次 commit")
    void countCommitsOnce() {
        when(mapper.count(eq("餐饮"), any(), any())).thenReturn(3L);

        assertThat(new MerchantArchiveDao(sessionFactory).count("餐饮", null, null)).isEqualTo(3L);
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("多次读调用各自开 session（不共享长连接）")
    void eachReadOpensOwnSession() {
        new MerchantArchiveDao(sessionFactory).count(null, null, null);
        new MerchantArchiveDao(sessionFactory).count(null, null, null);

        verify(sessionFactory, times(2)).openSession();
        verify(session, times(2)).commit();
        verify(session, times(2)).close();
    }

    @Test
    @DisplayName("读异常时不 commit（close 即回滚）")
    void readFailureDoesNotCommit() {
        when(mapper.selectById(1L)).thenThrow(new IllegalStateException("db down"));

        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () -> new MerchantArchiveDao(sessionFactory).selectById(1L))
                .isInstanceOf(IllegalStateException.class);

        verify(session, times(0)).commit();
        verify(session, times(1)).close();
    }
}