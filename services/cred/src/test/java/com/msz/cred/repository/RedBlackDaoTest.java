package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.pojo.bo.RedBlackPageRow;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

/** {@link RedBlackDao} 单测：一次刷新（落榜删除 + 上榜覆盖）单 session 一次 commit。 */
class RedBlackDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private RedBlackMapper mapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        mapper = mock(RedBlackMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(sessionFactory.openSession(true)).thenReturn(session);
        when(session.getMapper(RedBlackMapper.class)).thenReturn(mapper);
    }

    @Test
    @DisplayName("刷新：先删除落榜主体、再逐条 upsert 上榜，只 commit 一次")
    void refreshDeletesThenUpsertsWithSingleCommit() {
        when(mapper.deleteBySubject(anyString(), anyLong())).thenReturn(1);
        when(mapper.upsert(any())).thenReturn(2);

        RedBlack removal = redBlack("MERCHANT", 9L, "RED", 70);
        RedBlack upsert = redBlack("MERCHANT", 1L, "BLACK", 55);

        new RedBlackDao(sessionFactory).refresh(List.of(upsert), List.of(removal));

        InOrder order = inOrder(mapper, session);
        order.verify(mapper).deleteBySubject("MERCHANT", 9L);
        order.verify(mapper).upsert(upsert);
        order.verify(session).commit();
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("空刷新也保持一个 session 一次 commit（调度任务无变化时的确定行为）")
    void emptyRefreshStillCommitsOnce() {
        new RedBlackDao(sessionFactory).refresh(List.of(), List.of());

        verify(mapper, never()).upsert(any());
        verify(mapper, never()).deleteBySubject(anyString(), anyLong());
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("刷新中途抛异常 → 不 commit（整批不生效）")
    void refreshFailureDoesNotCommit() {
        when(mapper.upsert(any())).thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> new RedBlackDao(sessionFactory)
                .refresh(List.of(redBlack("MERCHANT", 1L, "RED", 90)), List.of()))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("榜单分页 / 总数各一 session 一次 commit")
    void readsOpenOneSessionEach() {
        List<RedBlack> expected = List.of(redBlack("MERCHANT", 1L, "RED", 90));
        when(mapper.selectPage(eq("MERCHANT"), eq("RED"), eq("餐饮"), eq(0), eq(10)))
                .thenReturn(expected);
        when(mapper.count("MERCHANT", "RED", "餐饮")).thenReturn(1L);

        RedBlackDao dao = new RedBlackDao(sessionFactory);
        assertThat(dao.selectPage("MERCHANT", "RED", "餐饮", 0, 10)).isSameAs(expected);
        assertThat(dao.count("MERCHANT", "RED", "餐饮")).isEqualTo(1L);

        verify(session, never()).commit();
    }

    @Test
    @DisplayName("selectPageWithTotal：筛选与分页参数原样下传、透传结果，只读不 commit")
    void selectPageWithTotalPassesFiltersWithoutCommit() {
        List<RedBlackPageRow> expected = List.of(new RedBlackPageRow());
        when(mapper.selectPageWithTotal("MERCHANT", "RED", "餐饮", 10, 10)).thenReturn(expected);

        List<RedBlackPageRow> actual = new RedBlackDao(sessionFactory)
                .selectPageWithTotal("MERCHANT", "RED", "餐饮", 10, 10);

        assertThat(actual).isSameAs(expected);
        verify(sessionFactory, times(1)).openSession(true);
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    private static RedBlack redBlack(String subjectType, long subjectId, String listType, int score) {
        RedBlack redBlack = new RedBlack();
        redBlack.setRedblackId(subjectId * 100);
        redBlack.setSubjectType(subjectType);
        redBlack.setSubjectId(subjectId);
        redBlack.setName("张*饭馆");
        redBlack.setListType(listType);
        redBlack.setScore(new BigDecimal(score));
        redBlack.setReason(listType.equals("RED") ? "信用分≥85 入红榜" : "信用分<60 入黑榜");
        redBlack.setCategory("餐饮");
        redBlack.setEffectiveAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        redBlack.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return redBlack;
    }
}
