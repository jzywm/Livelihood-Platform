package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.PriceList;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

/** {@link PriceListDao} 单测：版本锁 0 行 → 3007、不 commit；成功时一个 session 一次 commit。 */
class PriceListDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private PriceListMapper priceListMapper;
    private MerchantArchiveMapper archiveMapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        priceListMapper = mock(PriceListMapper.class);
        archiveMapper = mock(MerchantArchiveMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(PriceListMapper.class)).thenReturn(priceListMapper);
        when(session.getMapper(MerchantArchiveMapper.class)).thenReturn(archiveMapper);
    }

    @Test
    @DisplayName("发布新版本：先推进 archive.price_version 再插入版本行，只 commit 一次")
    void publishVersionAdvancesSnapshotThenInsertsAndCommitsOnce() {
        when(archiveMapper.advancePriceVersion(anyLong(), anyInt(), anyInt(), any())).thenReturn(1);
        when(priceListMapper.insert(any())).thenReturn(1);

        new PriceListDao(sessionFactory).publishVersion(priceList(4), 3);

        InOrder order = inOrder(archiveMapper, priceListMapper, session);
        order.verify(archiveMapper).advancePriceVersion(1L, 3, 4, LocalDateTime.of(2026, 1, 1, 0, 0));
        order.verify(priceListMapper).insert(any());
        order.verify(session).commit();
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("版本锁未命中（advancePriceVersion 0 行）→ 3007，不插入版本行、不 commit")
    void staleVersionTranslatesTo3007WithoutInsertOrCommit() {
        when(archiveMapper.advancePriceVersion(anyLong(), anyInt(), anyInt(), any())).thenReturn(0);

        assertThatThrownBy(() -> new PriceListDao(sessionFactory).publishVersion(priceList(4), 3))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3007));

        verify(priceListMapper, never()).insert(any());
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("版本推进成功但插入抛异常 → 不 commit（版本行与快照都不生效）")
    void insertFailureAfterVersionAdvanceDoesNotCommit() {
        when(archiveMapper.advancePriceVersion(anyLong(), anyInt(), anyInt(), any())).thenReturn(1);
        when(priceListMapper.insert(any())).thenThrow(new IllegalStateException("duplicate version"));

        assertThatThrownBy(() -> new PriceListDao(sessionFactory).publishVersion(priceList(4), 3))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("读当前版本 / 历史版本各自一 session 一次 commit")
    void readsOpenOneSessionEach() {
        PriceList latest = priceList(3);
        when(priceListMapper.selectLatestByMerchantId(1L)).thenReturn(latest);
        when(priceListMapper.selectHistoryByMerchantId(1L)).thenReturn(List.of(latest));

        PriceListDao dao = new PriceListDao(sessionFactory);
        assertThat(dao.selectLatest(1L)).isSameAs(latest);
        assertThat(dao.selectHistory(1L)).containsExactly(latest);

        verify(sessionFactory, times(2)).openSession();
        verify(session, times(2)).commit();
    }

    private static PriceList priceList(int version) {
        PriceList priceList = new PriceList();
        priceList.setPriceListId(10L + version);
        priceList.setMerchantId(1L);
        priceList.setVersion(version);
        priceList.setItems("[{\"name\":\"洗剪吹\",\"price\":30}]");
        priceList.setStatus("PUBLISHED");
        priceList.setUpdatedBy(2L);
        priceList.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        priceList.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return priceList;
    }
}