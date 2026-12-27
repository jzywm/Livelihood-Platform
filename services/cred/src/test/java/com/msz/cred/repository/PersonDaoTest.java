package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Person;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

/** {@link PersonDao} 单测：建档两表一个 session 一次 commit；重复建档 0 行 → 3008。 */
class PersonDaoTest {

    private SqlSessionFactory sessionFactory;
    private SqlSession session;
    private PersonMapper personMapper;
    private CertificateMapper certificateMapper;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        personMapper = mock(PersonMapper.class);
        certificateMapper = mock(CertificateMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(sessionFactory.openSession(true)).thenReturn(session);
        when(session.getMapper(PersonMapper.class)).thenReturn(personMapper);
        when(session.getMapper(CertificateMapper.class)).thenReturn(certificateMapper);
    }

    @Test
    @DisplayName("建档两表：person → certificate 逐张，只 commit 一次")
    void onboardWritesPersonAndCertificatesWithSingleCommit() {
        when(personMapper.insert(any())).thenReturn(1);
        when(certificateMapper.insert(any())).thenReturn(1);

        new PersonDao(sessionFactory).onboard(person(), List.of(certificate(10L), certificate(11L)));

        InOrder order = inOrder(personMapper, certificateMapper, session);
        order.verify(personMapper).insert(any());
        order.verify(certificateMapper, times(2)).insert(any());
        order.verify(session).commit();
        verify(session, times(1)).commit();
    }

    @Test
    @DisplayName("person.insert 0 行（uk_account 命中）→ 3008，不写证照、不 commit")
    void duplicatePersonTranslatesTo3008WithoutCommit() {
        when(personMapper.insert(any())).thenReturn(0);

        assertThatThrownBy(() -> new PersonDao(sessionFactory).onboard(person(), List.of()))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3008));

        verify(certificateMapper, never()).insert(any());
        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("证照写到一半抛异常 → 不 commit")
    void certificateFailureDoesNotCommit() {
        when(personMapper.insert(any())).thenReturn(1);
        when(certificateMapper.insert(any())).thenThrow(new IllegalStateException("cert failed"));

        assertThatThrownBy(() -> new PersonDao(sessionFactory)
                .onboard(person(), List.of(certificate(10L))))
                .isInstanceOf(IllegalStateException.class);

        verify(session, never()).commit();
        verify(session, times(1)).close();
    }

    @Test
    @DisplayName("读主键 / 读账户各一 session 一次 commit")
    void readsOpenOneSessionEach() {
        Person expected = person();
        when(personMapper.selectById(1L)).thenReturn(expected);
        when(personMapper.selectByAccountId(2L)).thenReturn(expected);

        PersonDao dao = new PersonDao(sessionFactory);
        assertThat(dao.selectById(1L)).isSameAs(expected);
        assertThat(dao.selectByAccountId(2L)).isSameAs(expected);

        verify(sessionFactory, times(2)).openSession(true);
        verify(session, never()).commit();
    }

    private static Person person() {
        Person person = new Person();
        person.setPersonId(1L);
        person.setAccountId(2L);
        person.setName("李华");
        person.setIdNo("130100199001010000");
        person.setOccupation("厨师");
        person.setAuditStatus("PENDING");
        person.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        person.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return person;
    }

    private static Certificate certificate(long id) {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(id);
        certificate.setSubjectType("PERSON");
        certificate.setSubjectId(1L);
        certificate.setCertType("HEALTH_CERT");
        certificate.setFileUrl("oss/health-" + id);
        certificate.setAuditStatus("PENDING");
        certificate.setCertStatus("VALID");
        certificate.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        certificate.setUpdatedAt(LocalDateTime.of(2026, 1, 1, 0, 0));
        return certificate;
    }
}
