package com.msz.cred.application.person;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PersonSubmitResult;
import com.msz.cred.pojo.dto.PersonOnboardRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.repository.PersonDao;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * {@link PersonOnboardService} 单测（CRED-10）：成功建档（p_ 前缀 / PENDING / 证照逐张一行）、
 * 3001 实名未完成、3010 年龄 &lt;16（断言不落库）、1001/1002/1003/2001 入参闸门、OCR 失败不阻断。
 */
class PersonOnboardServiceTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 21);
    private static final String ACCOUNT_ID = "42";
    private static final String ID_NO = "110101199001011234";

    private PersonDao personDao;
    private AccPort accPort;
    private AicorePort aicorePort;
    private IdGenerator idGenerator;
    private PersonOnboardService service;

    @BeforeEach
    void setUp() {
        personDao = mock(PersonDao.class);
        accPort = mock(AccPort.class);
        aicorePort = mock(AicorePort.class);
        idGenerator = mock(IdGenerator.class);
        service = new PersonOnboardService(personDao, accPort, aicorePort, idGenerator);
    }

    @Test
    @DisplayName("建档成功：返回 p_ 前缀 + PENDING，person 与逐张 certificate（subject_type=PERSON）原子落库")
    void onboardWritesPersonAndCertificates() {
        givenVerifiedRealname(LocalDate.of(1990, 1, 1));
        when(idGenerator.nextId()).thenReturn(7001L, 8001L, 8002L, 8003L);
        when(aicorePort.submitOcr(anyString(), anyString())).thenReturn("stub-ocr-task");

        PersonSubmitResult result = service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of("health/a.jpg", "health/b.jpg"), List.of("skill/a.jpg")),
                TODAY);

        assertThat(result.personId()).isEqualTo("p_7001");
        assertThat(result.auditStatus()).isEqualTo("PENDING");

        ArgumentCaptor<Person> personCaptor = ArgumentCaptor.forClass(Person.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<Certificate>> certificatesCaptor = ArgumentCaptor.forClass(List.class);
        verify(personDao).onboard(personCaptor.capture(), certificatesCaptor.capture());

        Person person = personCaptor.getValue();
        assertThat(person.getPersonId()).isEqualTo(7001L);
        assertThat(person.getAccountId()).isEqualTo(42L);
        assertThat(person.getName()).isEqualTo("李伟华");
        assertThat(person.getIdNo()).isEqualTo(ID_NO);
        assertThat(person.getOccupation()).isEqualTo("厨师");
        assertThat(person.getAuditStatus()).isEqualTo("PENDING");
        assertThat(person.getCreatedAt()).isNotNull();
        assertThat(person.getUpdatedAt()).isNotNull();

        List<Certificate> certificates = certificatesCaptor.getValue();
        assertThat(certificates).hasSize(3);
        assertThat(certificates).extracting(Certificate::getCertType)
                .containsExactly(CertType.HEALTH_CERT.code(), CertType.HEALTH_CERT.code(),
                        CertType.SKILL_CERT.code());
        assertThat(certificates).extracting(Certificate::getFileUrl)
                .containsExactly("health/a.jpg", "health/b.jpg", "skill/a.jpg");
        assertThat(certificates).extracting(Certificate::getCertificateId)
                .containsExactly(8001L, 8002L, 8003L);
        assertThat(certificates).allSatisfy(certificate -> {
            assertThat(certificate.getSubjectType()).isEqualTo("PERSON");
            assertThat(certificate.getSubjectId()).isEqualTo(7001L);
            assertThat(certificate.getAuditStatus()).isEqualTo("PENDING");
            assertThat(certificate.getCertStatus()).isEqualTo("VALID");
            assertThat(certificate.getOcrResult()).isNull();
        });
        verify(aicorePort, times(3)).submitOcr(anyString(), anyString());
    }

    @Test
    @DisplayName("无证照：person 落库、certificate 空表")
    void onboardWithoutCertificatesWritesEmptyCertificateList() {
        givenVerifiedRealname(LocalDate.of(1990, 1, 1));
        when(idGenerator.nextId()).thenReturn(7001L);

        service.onboard(ACCOUNT_ID, new PersonOnboardRequest("家政", null, null), TODAY);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<Certificate>> certificatesCaptor = ArgumentCaptor.forClass(List.class);
        verify(personDao).onboard(any(), certificatesCaptor.capture());
        assertThat(certificatesCaptor.getValue()).isEmpty();
        verifyNoInteractions(aicorePort);
    }

    @Test
    @DisplayName("实名未完成 → 3001，且不取号、不落库")
    void incompleteRealnameIs3001WithoutPersistence() {
        when(accPort.realnameProfile(ACCOUNT_ID)).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.INCOMPLETE, LocalDate.of(1990, 1, 1), "李伟华", ID_NO));

        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of("health/a.jpg"), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3001));

        verify(accPort).realnameProfile(eq(ACCOUNT_ID));
        verifyNoInteractions(personDao, idGenerator, aicorePort);
    }

    @Test
    @DisplayName("实名回传缺出生日期（无法判定年龄）→ 3001，不落库")
    void missingBirthDateIs3001() {
        when(accPort.realnameProfile(ACCOUNT_ID)).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, null, "李伟华", ID_NO));

        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3001));

        verifyNoInteractions(personDao, idGenerator);
    }

    @Test
    @DisplayName("实名回传缺姓名 → 3001，不落库")
    void missingRealnameNameIs3001() {
        when(accPort.realnameProfile(ACCOUNT_ID)).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, LocalDate.of(1990, 1, 1), " ", ID_NO));

        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3001));

        verifyNoInteractions(personDao, idGenerator);
    }

    @Test
    @DisplayName("年龄 <16 → 3010，且不取号、不落库")
    void minorIs3010WithoutPersistence() {
        givenVerifiedRealname(TODAY.minusYears(15));

        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of("health/a.jpg"), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3010));

        verifyNoInteractions(personDao, idGenerator, aicorePort);
    }

    @Test
    @DisplayName("生日当天满 16 周岁可建档（边界不误杀）")
    void exactlySixteenIsAllowed() {
        givenVerifiedRealname(TODAY.minusYears(16));
        when(idGenerator.nextId()).thenReturn(7001L);

        PersonSubmitResult result = service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY);

        assertThat(result.personId()).isEqualTo("p_7001");
    }

    @Test
    @DisplayName("缺职业 → 1001，且不查实名、不落库")
    void missingOccupationIs1001() {
        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("  ", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(1001));

        verifyNoInteractions(accPort, personDao, idGenerator);
    }

    @Test
    @DisplayName("职业超长（>50）→ 1003，不落库")
    void tooLongOccupationIs1003() {
        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("职".repeat(51), List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(1003));

        verifyNoInteractions(accPort, personDao, idGenerator);
    }

    @Test
    @DisplayName("证照对象键为空 → 1001，不落库")
    void blankCertificateKeyIs1001() {
        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of(""), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(1001));

        verifyNoInteractions(accPort, personDao, idGenerator);
    }

    @Test
    @DisplayName("账户号非十进制 → 1002，不查实名、不落库")
    void nonNumericAccountIdIs1002() {
        assertThatThrownBy(() -> service.onboard("abc",
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(1002));

        verifyNoInteractions(accPort, personDao, idGenerator);
    }

    @Test
    @DisplayName("账户号空白 → 2001，不落库")
    void blankAccountIdIs2001() {
        assertThatThrownBy(() -> service.onboard(" ",
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(2001));

        verifyNoInteractions(accPort, personDao, idGenerator);
    }

    @Test
    @DisplayName("重复建档（uk_account）：DAO 的 3008 原样向上抛")
    void duplicateAccountPropagates3008() {
        givenVerifiedRealname(LocalDate.of(1990, 1, 1));
        when(idGenerator.nextId()).thenReturn(7001L);
        doThrow(new CredBusinessException(3008, "该账户已存在人员档案"))
                .when(personDao).onboard(any(), any());

        assertThatThrownBy(() -> service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of(), List.of()), TODAY))
                .isInstanceOf(CredBusinessException.class)
                .satisfies(error -> assertThat(((CredBusinessException) error).code()).isEqualTo(3008));
    }

    @Test
    @DisplayName("OCR 预审失败只记 WARN：建档仍成功，ocr_result 保持 NULL（R-13）")
    void ocrFailureDoesNotBlockOnboarding() {
        givenVerifiedRealname(LocalDate.of(1990, 1, 1));
        when(idGenerator.nextId()).thenReturn(7001L, 8001L);
        when(aicorePort.submitOcr(anyString(), anyString())).thenThrow(new IllegalStateException("AICORE down"));

        PersonSubmitResult result = service.onboard(ACCOUNT_ID,
                new PersonOnboardRequest("厨师", List.of("health/a.jpg"), List.of()), TODAY);

        assertThat(result.personId()).isEqualTo("p_7001");
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<Certificate>> certificatesCaptor = ArgumentCaptor.forClass(List.class);
        verify(personDao).onboard(any(), certificatesCaptor.capture());
        assertThat(certificatesCaptor.getValue()).hasSize(1);
        assertThat(certificatesCaptor.getValue().get(0).getOcrResult()).isNull();
        verify(aicorePort, times(1)).submitOcr(anyString(), anyString());
    }

    private void givenVerifiedRealname(LocalDate birthDate) {
        when(accPort.realnameProfile(ACCOUNT_ID)).thenReturn(
                new AccPort.RealnameProfile(AccPort.RealnameState.VERIFIED, birthDate, "李伟华", ID_NO));
    }
}