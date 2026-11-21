package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.pojo.entity.Certificate;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** {@link CertificateDao} 单测：读用例一方法一 session；单张更新一次 commit。 */
class CertificateDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private CertificateMapper mapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        mapper = mock(CertificateMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(CertificateMapper.class)).thenReturn(mapper);
    }

    @Test
    @DisplayName("按主体读证照列表：一 session 一次 commit")
    void selectBySubjectCommitsOnce() {
        List<Certificate> expected = List.of(certificate());
        when(mapper.selectBySubject("MERCHANT", 1L)).thenReturn(expected);

        assertThat(new CertificateDao(sessionFactory).selectBySubject("MERCHANT", 1L)).isSameAs(expected);
        verify(session, times(1)).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("更新单张证照：一 session 一次 commit")
    void updateCommitsOnce() {
        when(mapper.update(any())).thenReturn(1);

        new CertificateDao(sessionFactory).update(certificate());

        verify(mapper, times(1)).update(any());
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("更新抛异常 → 不 commit")
    void updateFailureDoesNotCommit() {
        when(mapper.update(any())).thenThrow(new IllegalStateException("cert missing"));

        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () -> new CertificateDao(sessionFactory).update(certificate()))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    private static Certificate certificate() {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(3L);
        certificate.setSubjectType("MERCHANT");
        certificate.setSubjectId(1L);
        certificate.setCertType("LICENSE");
        certificate.setCertName("营业执照");
        certificate.setFileUrl("oss/license");
        certificate.setAuditStatus("PENDING");
        certificate.setCertStatus("VALID");
        certificate.setValidTo(LocalDate.of(2030, 12, 31));
        certificate.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        certificate.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return certificate;
    }
}