package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantUpdateResult;
import com.msz.cred.pojo.dto.MerchantUpdateRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * CRED-05 档案维护（{@link MerchantProfileUpdateService}）单测：
 * 本人成功（scope/contact/证照 + 销警 + 留痕）、非本人 2002、不存在 3005、全空 1001、OCR 3003。
 */
class MerchantProfileUpdateServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);
    private static final LocalDateTime BEFORE = NOW.minusDays(1);
    private static final String NEW_IMAGE = "cert/oss/2026/01/license002.jpg";

    private MerchantDao merchantDao;
    private MerchantArchiveDao archiveDao;
    private CertificateDao certificateDao;
    private MerchantOcrPrecheck ocrPrecheck;
    private MerchantProfileUpdateService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        archiveDao = mock(MerchantArchiveDao.class);
        certificateDao = mock(CertificateDao.class);
        ocrPrecheck = mock(MerchantOcrPrecheck.class);
        service = new MerchantProfileUpdateService(merchantDao, archiveDao, certificateDao, ocrPrecheck);
    }

    private static AuthContext auth(String accountId) {
        return new AuthContext(accountId, Role.MERCHANT, false, null);
    }

    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(9001L);
        merchant.setAccountId(1001L);
        merchant.setName("张*华");
        merchant.setCategory("餐饮");
        merchant.setScope("旧范围");
        merchant.setUpdatedAt(BEFORE);
        return merchant;
    }

    private static MerchantArchive archive() {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(9001L);
        archive.setName("张*华");
        archive.setCategory("餐饮");
        archive.setAnomalyTags("[\"证照临期\",\"投诉激增\"]");
        archive.setUpdatedAt(BEFORE);
        return archive;
    }

    private static Certificate licenseCertificate() {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(5001L);
        certificate.setSubjectType(SubjectType.MERCHANT.code());
        certificate.setSubjectId(9001L);
        certificate.setCertType(CertType.LICENSE.code());
        certificate.setFileUrl("cert/oss/2026/01/license001.jpg");
        certificate.setUpdatedAt(BEFORE);
        return certificate;
    }

    @Test
    @DisplayName("本人维护成功：scope/contact 与证照更新、证照类销警、updated_at 回填并返回 m_ 前缀")
    void ownerUpdatesProfileAndClearsCertAnomalyTags() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(archiveDao.selectById(9001L)).thenReturn(archive());
        when(certificateDao.selectBySubject(SubjectType.MERCHANT.code(), 9001L))
                .thenReturn(List.of(licenseCertificate()));
        when(ocrPrecheck.precheckLicense(9001L, NEW_IMAGE)).thenReturn("task-1");

        MerchantUpdateResult result = service.update(auth("1001"), 9001L,
                new MerchantUpdateRequest(NEW_IMAGE, null, "新范围", "13800000000"), NOW);

        ArgumentCaptor<Merchant> merchantCaptor = ArgumentCaptor.forClass(Merchant.class);
        ArgumentCaptor<MerchantArchive> archiveCaptor = ArgumentCaptor.forClass(MerchantArchive.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<Certificate>> certificatesCaptor = ArgumentCaptor.forClass(List.class);
        verify(merchantDao).updateProfile(
                merchantCaptor.capture(), archiveCaptor.capture(), certificatesCaptor.capture());

        assertThat(merchantCaptor.getValue().getScope()).isEqualTo("新范围");
        assertThat(merchantCaptor.getValue().getContact()).isEqualTo("13800000000");
        assertThat(merchantCaptor.getValue().getUpdatedAt()).isEqualTo(NOW);

        assertThat(archiveCaptor.getValue().getAnomalyTags()).isEqualTo("[\"投诉激增\"]");
        assertThat(archiveCaptor.getValue().getUpdatedAt()).isEqualTo(NOW);

        assertThat(certificatesCaptor.getValue()).hasSize(1);
        assertThat(certificatesCaptor.getValue().get(0).getFileUrl()).isEqualTo(NEW_IMAGE);
        assertThat(certificatesCaptor.getValue().get(0).getUpdatedAt()).isEqualTo(NOW);

        assertThat(result.merchantId()).isEqualTo("m_9001");
        assertThat(result.updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("非本人维护 → 2002 且不写库（响应不含目标对象业务字段由接入层断言）")
    void nonOwnerRejectedWith2002() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.update(auth("2002"), 9001L,
                new MerchantUpdateRequest(null, null, "新范围", null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.FORBIDDEN);
        verify(merchantDao, never()).updateProfile(any(), any(), anyList());
    }

    @Test
    @DisplayName("商户不存在 → 3005")
    void missingMerchantRejectedWith3005() {
        when(merchantDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.update(auth("1001"), 9001L,
                new MerchantUpdateRequest(null, null, "新范围", null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.MERCHANT_NOT_ONBOARDED);
    }

    @Test
    @DisplayName("四项全空（契约「至少提交一个更新项」）→ 1001，不写库")
    void emptyUpdateRejectedWith1001() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.update(auth("1001"), 9001L,
                new MerchantUpdateRequest(null, null, null, "  "), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_MISSING);
        verify(merchantDao, never()).updateProfile(any(), any(), anyList());
    }

    @Test
    @DisplayName("证照图像 OCR 预审失败 → 3003 且不写库")
    void ocrFailureRejectedWith3003() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(archiveDao.selectById(9001L)).thenReturn(archive());
        when(certificateDao.selectBySubject(SubjectType.MERCHANT.code(), 9001L))
                .thenReturn(List.of(licenseCertificate()));
        when(ocrPrecheck.precheckLicense(9001L, NEW_IMAGE))
                .thenThrow(new CredBusinessException(ErrorCode.LICENSE_FAILED, "证照图像不存在"));

        assertThatThrownBy(() -> service.update(auth("1001"), 9001L,
                new MerchantUpdateRequest(NEW_IMAGE, null, null, null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.LICENSE_FAILED);
        verify(merchantDao, never()).updateProfile(any(), any(), anyList());
    }
}