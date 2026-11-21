package com.msz.cred.application.person;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.msz.cred.application.port.AuthContext;
import com.msz.cred.application.port.EmpPort;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PersonArchiveResult;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.PersonDao;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link PersonArchiveService} 单测（CRED-11）：本人 / 监管 / 他人三条授权路径 + 3006、
 * 姓名脱敏、结果不含 {@code idNo}、履历经 EmpPort 只读聚合且空列表不为 null、信用分只读引用。
 */
class PersonArchiveServiceTest {

    private static final long PERSON_ID = 7001L;
    private static final long OWNER_ACCOUNT_ID = 42L;

    private PersonDao personDao;
    private CertificateDao certificateDao;
    private CreditScoreDao creditScoreDao;
    private EmpPort empPort;
    private PersonArchiveService service;

    @BeforeEach
    void setUp() {
        personDao = mock(PersonDao.class);
        certificateDao = mock(CertificateDao.class);
        creditScoreDao = mock(CreditScoreDao.class);
        empPort = mock(EmpPort.class);
        service = new PersonArchiveService(personDao, certificateDao, creditScoreDao, empPort);
        when(empPort.employmentHistory(anyString())).thenReturn(List.of());
    }

    @Test
    @DisplayName("本人可读：name 脱敏为 李*华，健康证/技能证/履历/信用分齐全")
    void selfReadsMaskedArchive() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(List.of(
                certificate("HEALTH_CERT", "APPROVED", LocalDate.of(2027, 1, 31), null),
                certificate("SKILL_CERT", "PENDING", null, "中式烹调师（中级）")));
        when(creditScoreDao.select(anyString(), anyLong())).thenReturn(score("88.00"));

        PersonArchiveResult result = service.detail(PERSON_ID, auth("42", Role.WORKER));

        assertThat(result.personId()).isEqualTo("p_7001");
        assertThat(result.name()).isEqualTo("李*华");
        assertThat(result.occupation()).isEqualTo("厨师");
        assertThat(result.healthCert()).isNotNull();
        assertThat(result.healthCert().status()).isEqualTo("APPROVED");
        assertThat(result.healthCert().validTo()).isEqualTo(LocalDate.of(2027, 1, 31));
        assertThat(result.skillCerts()).hasSize(1);
        assertThat(result.skillCerts().get(0).name()).isEqualTo("中式烹调师（中级）");
        assertThat(result.skillCerts().get(0).status()).isEqualTo("PENDING");
        assertThat(result.employmentHistory()).isNotNull().isEmpty();
        assertThat(result.creditScore()).isEqualByComparingTo("88.00");
        assertThat(result.name()).isNotEqualTo("李伟华");
        assertThat(Arrays.stream(PersonArchiveResult.class.getRecordComponents())
                .map(component -> component.getName()))
                .doesNotContain("idNo", "id_no");
    }

    @Test
    @DisplayName("监管角色（REGULATOR）可读非本人档案")
    void regulatorReadsOtherPerson() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(List.of());

        PersonArchiveResult result = service.detail(PERSON_ID, auth("999", Role.REGULATOR));

        assertThat(result.personId()).isEqualTo("p_7001");
        assertThat(result.skillCerts()).isEmpty();
    }

    @Test
    @DisplayName("他人（非本人且非监管）→ 2002，且不读证照/履历/信用分")
    void nonOwnerIs2002WithoutReadingBusinessData() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());

        assertThatThrownBy(() -> service.detail(PERSON_ID, auth("999", Role.MERCHANT)))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(2002));

        verifyNoInteractions(certificateDao, creditScoreDao, empPort);
    }

    @Test
    @DisplayName("档案不存在 → 3006，且不读证照/履历/信用分")
    void missingPersonIs3006() {
        when(personDao.selectById(PERSON_ID)).thenReturn(null);

        assertThatThrownBy(() -> service.detail(PERSON_ID, auth("42", Role.WORKER)))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3006));

        verifyNoInteractions(certificateDao, creditScoreDao, empPort);
    }

    @Test
    @DisplayName("履历经 EmpPort 只读聚合：端口回传摘要时逐条映射")
    void employmentHistoryIsAggregatedFromEmpPort() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(List.of());
        when(empPort.employmentHistory("p_7001")).thenReturn(Arrays.asList("张记饭馆", null));

        PersonArchiveResult result = service.detail(PERSON_ID, auth("42", Role.WORKER));

        assertThat(result.employmentHistory()).hasSize(1);
        assertThat(result.employmentHistory().get(0).employerName()).isEqualTo("张记饭馆");
        assertThat(result.employmentHistory().get(0).startDate()).isNull();
    }

    @Test
    @DisplayName("EmpPort 返回 null：履历仍是空列表（不返回 null）")
    void nullEmploymentHistoryBecomesEmptyList() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(null);
        when(empPort.employmentHistory("p_7001")).thenReturn(null);
        when(creditScoreDao.select(anyString(), anyLong())).thenReturn(null);

        PersonArchiveResult result = service.detail(PERSON_ID, auth("42", Role.WORKER));

        assertThat(result.employmentHistory()).isNotNull().isEmpty();
        assertThat(result.skillCerts()).isNotNull().isEmpty();
        assertThat(result.healthCert()).isNull();
        assertThat(result.creditScore()).isNull();
        verify(creditScoreDao).select(anyString(), anyLong());
        verify(certificateDao).selectBySubject(anyString(), anyLong());
        verify(personDao, never()).selectByAccountId(anyLong());
    }

    @Test
    @DisplayName("商户证照（LICENSE/PERMIT）不进入人员档案聚合")
    void merchantCertificatesAreIgnored() {
        when(personDao.selectById(PERSON_ID)).thenReturn(person());
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(List.of(
                certificate("LICENSE", "APPROVED", null, null),
                certificate("SKILL_CERT", "APPROVED", null, "中式烹调师（中级）")));

        PersonArchiveResult result = service.detail(PERSON_ID, auth("42", Role.WORKER));

        assertThat(result.healthCert()).isNull();
        assertThat(result.skillCerts()).hasSize(1);
    }

    private static AuthContext auth(String accountId, Role role) {
        return new AuthContext(accountId, role, false, "jti-" + accountId);
    }

    private static Person person() {
        Person person = new Person();
        person.setPersonId(PERSON_ID);
        person.setAccountId(OWNER_ACCOUNT_ID);
        person.setName("李伟华");
        person.setIdNo("110101199001011234");
        person.setOccupation("厨师");
        person.setAuditStatus("PENDING");
        return person;
    }

    private static Certificate certificate(String certType, String auditStatus, LocalDate validTo, String certName) {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(1L);
        certificate.setSubjectType("PERSON");
        certificate.setSubjectId(PERSON_ID);
        certificate.setCertType(certType);
        certificate.setCertName(certName);
        certificate.setAuditStatus(auditStatus);
        certificate.setCertStatus("VALID");
        certificate.setValidTo(validTo);
        return certificate;
    }

    private static CreditScore score(String value) {
        CreditScore score = new CreditScore();
        score.setSubjectType("PERSON");
        score.setSubjectId(PERSON_ID);
        score.setScore(new BigDecimal(value));
        return score;
    }
}