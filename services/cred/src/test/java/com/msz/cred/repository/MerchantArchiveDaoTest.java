package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.bo.MerchantArchivePageRow;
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
        when(sessionFactory.openSession(true)).thenReturn(session);
        when(session.getMapper(MerchantArchiveMapper.class)).thenReturn(mapper);
    }

    @Test
    @DisplayName("selectById：只读自动提交 session，不额外 commit")
    void selectByIdOpensOneSessionWithoutCommit() {
        MerchantArchive expected = new MerchantArchive();
        expected.setMerchantId(1L);
        when(mapper.selectById(1L)).thenReturn(expected);

        assertThat(new MerchantArchiveDao(sessionFactory).selectById(1L)).isSameAs(expected);
        verify(sessionFactory, times(1)).openSession(true);
        verify(session, never()).commit();
    }

    @Test
    @DisplayName("selectPage：筛选参数原样下传，只读不 commit")
    void selectPagePassesFiltersWithoutCommit() {
        List<MerchantArchive> expected = List.of(new MerchantArchive());
        when(mapper.selectPage(eq("餐饮"), eq("%饭馆%"), any(BigDecimal.class), eq(0), eq(10)))
                .thenReturn(expected);

        List<MerchantArchive> actual = new MerchantArchiveDao(sessionFactory)
                .selectPage("餐饮", "%饭馆%", new BigDecimal("85"), 0, 10);

        assertThat(actual).isSameAs(expected);
        verify(session, never()).commit();
    }

    @Test
    @DisplayName("selectPageWithTotal：筛选与分页参数原样下传、透传结果，只读不 commit")
    void selectPageWithTotalPassesFiltersWithoutCommit() {
        List<MerchantArchivePageRow> expected = List.of(new MerchantArchivePageRow());
        when(mapper.selectPageWithTotal(eq("餐饮"), eq("%饭馆%"), eq(new BigDecimal("85")),
                eq(20), eq(10))).thenReturn(expected);

        List<MerchantArchivePageRow> actual = new MerchantArchiveDao(sessionFactory)
                .selectPageWithTotal("餐饮", "%饭馆%", new BigDecimal("85"), 20, 10);

        assertThat(actual).isSameAs(expected);
        verify(sessionFactory, times(1)).openSession(true);
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("count：只读自动提交 session，不额外 commit")
    void countWithoutCommit() {
        when(mapper.count(eq("餐饮"), any(), any())).thenReturn(3L);

        assertThat(new MerchantArchiveDao(sessionFactory).count("餐饮", null, null)).isEqualTo(3L);
        verify(session, never()).commit();
    }

    @Test
    @DisplayName("多次读调用各自开 session（不共享长连接）")
    void eachReadOpensOwnSession() {
        new MerchantArchiveDao(sessionFactory).count(null, null, null);
        new MerchantArchiveDao(sessionFactory).count(null, null, null);

        verify(sessionFactory, times(2)).openSession(true);
        verify(session, never()).commit();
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
