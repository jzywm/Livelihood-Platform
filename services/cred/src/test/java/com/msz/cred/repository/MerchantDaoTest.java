package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

/**
 * {@link MerchantDao} 单测（任务 1.6）：mock {@link SqlSessionFactory}/{@link SqlSession}。
 *
 * <p>覆盖「0 行 → 既有业务码」与「异常不 commit」，以及跨表写用例「同一 session 依次执行、
 * 只 commit 一次」。</p>
 */
class MerchantDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private MerchantMapper merchantMapper;
    private MerchantArchiveMapper archiveMapper;
    private CertificateMapper certificateMapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        merchantMapper = mock(MerchantMapper.class);
        archiveMapper = mock(MerchantArchiveMapper.class);
        certificateMapper = mock(CertificateMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(sessionFactory.openSession(true)).thenReturn(session);
        when(session.getMapper(MerchantMapper.class)).thenReturn(merchantMapper);
        when(session.getMapper(MerchantArchiveMapper.class)).thenReturn(archiveMapper);
        when(session.getMapper(CertificateMapper.class)).thenReturn(certificateMapper);
    }

    @Test
    @DisplayName("入驻三表：同一 session 依次写 merchant → archive → certificate，只 commit 一次")
    void onboardWritesThreeTablesInOneSessionWithSingleCommit() {
        when(merchantMapper.insert(any())).thenReturn(1);
        when(archiveMapper.insert(any())).thenReturn(1);
        when(certificateMapper.insert(any())).thenReturn(1);

        new MerchantDao(sessionFactory).onboard(merchant(), archive(), certificate());

        InOrder order = inOrder(merchantMapper, archiveMapper, certificateMapper, session);
        order.verify(merchantMapper).insert(any());
        order.verify(archiveMapper).insert(any());
        order.verify(certificateMapper).insert(any());
        order.verify(session).commit();
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("merchant.insert 0 行（唯一键命中）→ 3008，且不写另外两表、不 commit")
    void duplicateMerchantInsertTranslatesTo3008WithoutCommit() {
        when(merchantMapper.insert(any())).thenReturn(0);

        assertThatThrownBy(() -> new MerchantDao(sessionFactory).onboard(merchant(), archive(), certificate()))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3008));

        verify(archiveMapper, never()).insert(any());
        verify(certificateMapper, never()).insert(any());
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("跨表写到一半抛异常 → 不 commit（try-with-resources close 即回滚）")
    void exceptionMidOnboardDoesNotCommit() {
        when(merchantMapper.insert(any())).thenReturn(1);
        when(archiveMapper.insert(any())).thenThrow(new IllegalStateException("archive insert failed"));

        assertThatThrownBy(() -> new MerchantDao(sessionFactory).onboard(merchant(), archive(), certificate()))
                .isInstanceOf(IllegalStateException.class);

        verify(certificateMapper, never()).insert(any());
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("updateAuditStatus 0 行（状态锁未命中）→ 3007，不 commit")
    void auditStatusConflictTranslatesTo3007WithoutCommit() {
        when(merchantMapper.updateAuditStatus(anyLong(), anyString(), anyString(), any()))
                .thenReturn(0);

        assertThatThrownBy(() -> new MerchantDao(sessionFactory)
                .updateAuditStatus(1L, "PENDING", "APPROVED", LocalDateTime.of(2026, 1, 1, 0, 0)))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3007));

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("updateAuditStatus 1 行 → commit 一次")
    void auditStatusTransitionCommitsOnce() {
        when(merchantMapper.updateAuditStatus(anyLong(), anyString(), anyString(), any())).thenReturn(1);

        new MerchantDao(sessionFactory)
                .updateAuditStatus(1L, "PENDING", "APPROVED", LocalDateTime.of(2026, 1, 1, 0, 0));

        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("档案维护：merchant + archive + 两张证照同一 session，只 commit 一次")
    void updateProfileWritesAllRowsInOneSessionWithSingleCommit() {
        when(merchantMapper.updateProfile(any())).thenReturn(1);
        when(archiveMapper.updateSnapshot(any())).thenReturn(1);
        when(certificateMapper.update(any())).thenReturn(1);
        List<Certificate> certificates = List.of(certificate(), certificate());

        new MerchantDao(sessionFactory).updateProfile(merchant(), archive(), certificates);

        verify(merchantMapper).updateProfile(any());
        verify(archiveMapper).updateSnapshot(any());
        verify(certificateMapper, times(2)).update(any());
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("updateAgeGate：一个 session 一次 commit")
    void updateAgeGateCommitsOnce() {
        when(merchantMapper.updateAgeGate(anyLong(), anyBoolean(), any())).thenReturn(1);

        new MerchantDao(sessionFactory).updateAgeGate(9L, true, LocalDateTime.of(2026, 1, 1, 0, 0));

        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("读方法各自开一个 session 并返回 Mapper 结果")
    void readsOpenOneSessionPerCall() {
        Merchant expected = merchant();
        when(merchantMapper.selectById(7L)).thenReturn(expected);
        when(merchantMapper.selectByAccountId(8L)).thenReturn(expected);
        when(merchantMapper.selectByLicenseNoHash("hash")).thenReturn(expected);
        MerchantDao dao = new MerchantDao(sessionFactory);

        assertThat(dao.selectById(7L)).isSameAs(expected);
        assertThat(dao.selectByAccountId(8L)).isSameAs(expected);
        assertThat(dao.selectByLicenseNoHash("hash")).isSameAs(expected);

        verify(sessionFactory, times(3)).openSession(true);
        verify(session, never()).commit();
    }

    @Test
    @DisplayName("selectByAuditStatus/countByAuditStatus 转发 Mapper（limit/offset 不互换），各开一个自动提交 session")
    void auditStatusReadsForwardToMapperInAutoCommitSessions() {
        List<Merchant> expected = List.of(merchant());
        when(merchantMapper.selectByAuditStatus("PENDING", 20, 5)).thenReturn(expected);
        when(merchantMapper.countByAuditStatus("PENDING")).thenReturn(11L);
        MerchantDao dao = new MerchantDao(sessionFactory);

        assertThat(dao.selectByAuditStatus("PENDING", 5, 20)).isSameAs(expected);
        assertThat(dao.countByAuditStatus("PENDING")).isEqualTo(11L);

        verify(merchantMapper).selectByAuditStatus("PENDING", 20, 5);
        verify(merchantMapper).countByAuditStatus("PENDING");
        verify(sessionFactory, times(2)).openSession(true);
        verify(session, times(2)).close();
        verify(session, never()).commit();
    }

    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(1L);
        merchant.setAccountId(2L);
        merchant.setName("张记饭馆");
        merchant.setCategory("餐饮");
        merchant.setLicenseNo("91130100MA0A1B2C3D");
        merchant.setLicenseNoHash("hmac");
        merchant.setLegalPerson("张三");
        merchant.setScope("餐饮服务");
        merchant.setContact("13800000000");
        merchant.setAuditStatus("PENDING");
        merchant.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        merchant.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return merchant;
    }

    private static MerchantArchive archive() {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(1L);
        archive.setName("张记饭馆");
        archive.setCategory("餐饮");
        archive.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return archive;
    }

    private static Certificate certificate() {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(3L);
        certificate.setSubjectType("MERCHANT");
        certificate.setSubjectId(1L);
        certificate.setCertType("LICENSE");
        certificate.setFileUrl("oss/key");
        certificate.setAuditStatus("PENDING");
        certificate.setCertStatus("VALID");
        certificate.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        certificate.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return certificate;
    }
}
