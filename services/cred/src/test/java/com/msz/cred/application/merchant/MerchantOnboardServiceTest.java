package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.AuditStatus;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantSubmitResult;
import com.msz.cred.pojo.dto.MerchantOnboardRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.MerchantDao;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

/**
 * CRED-01 入驻用例（{@link MerchantOnboardService}）单测：成功 + 1001 + 3001 + 3003 + 3008 五条。
 *
 * <p>DAO 全部 mock（spec 硬要求：测试不得依赖真实 MySQL/Redis）；所有「不落库」断言都以
 * {@code merchantDao} 未被调用为准。</p>
 */
class MerchantOnboardServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0, 123_000_000);
    private static final String LICENSE_NO = "91130100MA0XXXXXXX";
    private static final String LICENSE_IMAGE = "cert/oss/2026/01/license001.jpg";
    private static final String HASH = "a".repeat(64);

    private MerchantDao merchantDao;
    private IdGenerator idGenerator;
    private MerchantLicenseFingerprint fingerprint;
    private AccPort accPort;
    private MerchantOcrPrecheck ocrPrecheck;
    private MerchantOnboardService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        idGenerator = mock(IdGenerator.class);
        fingerprint = mock(MerchantLicenseFingerprint.class);
        accPort = mock(AccPort.class);
        ocrPrecheck = mock(MerchantOcrPrecheck.class);
        service = new MerchantOnboardService(
                merchantDao, idGenerator, fingerprint, accPort, ocrPrecheck);
    }

    private static AuthContext auth() {
        return new AuthContext("1001", Role.MERCHANT, false, "jti-1");
    }

    private static MerchantOnboardRequest request(String licenseNo, String imageKey, String legalPerson,
                                                  String scope, String category) {
        return new MerchantOnboardRequest(licenseNo, imageKey, null, legalPerson, scope, category);
    }

    private static MerchantOnboardRequest validRequest() {
        return request(LICENSE_NO, LICENSE_IMAGE, "张伟华", "餐饮服务；食品销售", "餐饮");
    }

    private void stubVerifiedAndFresh(String ocrTaskId) {
        when(accPort.realnameProfile("1001")).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, LocalDate.of(1990, 1, 1), "张伟华", null));
        when(fingerprint.fingerprint(LICENSE_NO)).thenReturn(HASH);
        when(merchantDao.selectByLicenseNoHash(HASH)).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(9001L, 9002L);
        when(ocrPrecheck.precheckLicense(9001L, LICENSE_IMAGE)).thenReturn(ocrTaskId);
    }

    @Test
    @DisplayName("入驻成功：m_ 前缀 + PENDING，且 merchant/merchant_archive/certificate 三处一次性落库")
    void onboardWritesThreeTablesAndReturnsPrefixedMerchantId() {
        stubVerifiedAndFresh("stub-ocr:LICENSE:" + LICENSE_IMAGE);

        MerchantSubmitResult result = service.onboard(auth(), validRequest(), NOW);

        assertThat(result.merchantId()).isEqualTo("m_9001");
        assertThat(result.auditStatus()).isEqualTo(AuditStatus.PENDING.code());

        ArgumentCaptor<Merchant> merchantCaptor = ArgumentCaptor.forClass(Merchant.class);
        ArgumentCaptor<MerchantArchive> archiveCaptor = ArgumentCaptor.forClass(MerchantArchive.class);
        ArgumentCaptor<Certificate> certificateCaptor = ArgumentCaptor.forClass(Certificate.class);
        verify(merchantDao).onboard(
                merchantCaptor.capture(), archiveCaptor.capture(), certificateCaptor.capture());

        Merchant merchant = merchantCaptor.getValue();
        assertThat(merchant.getMerchantId()).isEqualTo(9001L);
        assertThat(merchant.getAccountId()).isEqualTo(1001L);
        assertThat(merchant.getAuditStatus()).isEqualTo(AuditStatus.PENDING.code());
        assertThat(merchant.getLicenseNoHash()).isEqualTo(HASH);
        // 密文列在实体里仍是明文（加密由 TypeHandler 负责，design D5）；响应侧只出脱敏形态。
        assertThat(merchant.getLicenseNo()).isEqualTo(LICENSE_NO);
        assertThat(merchant.getLegalPerson()).isEqualTo("张伟华");
        assertThat(merchant.isAgeGateRestricted()).isFalse();
        assertThat(merchant.getCreatedAt()).isEqualTo(NOW);
        // 契约无 name 字段：名称回落为法人姓名脱敏形态（DEVIATION，待 OCR 回填）。
        assertThat(merchant.getName()).isEqualTo("张*华");

        MerchantArchive archive = archiveCaptor.getValue();
        assertThat(archive.getMerchantId()).isEqualTo(9001L);
        assertThat(archive.getLicenseJson()).contains("91130100**********");
        assertThat(archive.getLicenseJson()).doesNotContain(LICENSE_NO);
        assertThat(archive.getAnomalyTags()).isEqualTo("[]");
        assertThat(archive.getPunishments()).isEqualTo("[]");
        assertThat(archive.getInspections()).isEqualTo("[]");
        assertThat(archive.getCreditScore()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(archive.getPriceVersion()).isZero();
        assertThat(archive.getUpdatedAt()).isEqualTo(NOW);

        Certificate license = certificateCaptor.getValue();
        assertThat(license.getCertificateId()).isEqualTo(9002L);
        assertThat(license.getSubjectType()).isEqualTo(SubjectType.MERCHANT.code());
        assertThat(license.getSubjectId()).isEqualTo(9001L);
        assertThat(license.getCertType()).isEqualTo(CertType.LICENSE.code());
        assertThat(license.getFileUrl()).isEqualTo(LICENSE_IMAGE);
        assertThat(license.getAuditStatus()).isEqualTo(AuditStatus.PENDING.code());
        assertThat(license.getCertStatus()).isEqualTo("VALID");
        // 裁决 R-13：AICORE 任务号不是 JSON，ocr_result 一律留 NULL。
        assertThat(license.getOcrResult()).isNull();
    }

    @Test
    @DisplayName("契约必填五项缺失 → 1001，且不查库、不落库")
    void missingRequiredFieldsRejectedWith1001() {
        List<MerchantOnboardRequest> invalid = List.of(
                request(null, LICENSE_IMAGE, "张伟华", "餐饮服务", "餐饮"),
                request(LICENSE_NO, " ", "张伟华", "餐饮服务", "餐饮"),
                request(LICENSE_NO, LICENSE_IMAGE, null, "餐饮服务", "餐饮"),
                request(LICENSE_NO, LICENSE_IMAGE, "张伟华", "  ", "餐饮"),
                request(LICENSE_NO, LICENSE_IMAGE, "张伟华", "餐饮服务", null));

        for (MerchantOnboardRequest request : invalid) {
            assertThatThrownBy(() -> service.onboard(auth(), request, NOW))
                    .isInstanceOf(CredBusinessException.class)
                    .extracting(e -> ((CredBusinessException) e).code())
                    .isEqualTo(ErrorCode.PARAM_MISSING);
        }
        verifyNoInteractions(merchantDao, accPort, ocrPrecheck);
    }

    @Test
    @DisplayName("实名未完成（INCOMPLETE / UNKNOWN）→ 3001，且不落库")
    void realnameIncompleteRejectedWith3001() {
        for (AccPort.RealnameState state : List.of(
                AccPort.RealnameState.INCOMPLETE, AccPort.RealnameState.UNKNOWN)) {
            Mockito.reset(accPort, merchantDao);
            when(accPort.realnameProfile("1001")).thenReturn(
                    new AccPort.RealnameProfile(state, null, null, null));

            assertThatThrownBy(() -> service.onboard(auth(), validRequest(), NOW))
                    .isInstanceOf(CredBusinessException.class)
                    .extracting(e -> ((CredBusinessException) e).code())
                    .isEqualTo(ErrorCode.REALNAME_INCOMPLETE);
            verify(merchantDao, never()).onboard(any(), any(), any());
        }
    }

    @Test
    @DisplayName("同一营业执照（license_no_hash 命中）→ 3008，且不新增行")
    void duplicateLicenseRejectedWith3008() {
        when(accPort.realnameProfile("1001")).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, LocalDate.of(1990, 1, 1), "张伟华", null));
        when(fingerprint.fingerprint(LICENSE_NO)).thenReturn(HASH);
        when(merchantDao.selectByLicenseNoHash(HASH)).thenReturn(new Merchant());

        assertThatThrownBy(() -> service.onboard(auth(), validRequest(), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
        verify(merchantDao, never()).onboard(any(), any(), any());
    }

    @Test
    @DisplayName("OCR 预审失败（3003）→ 不落库（异常穿透到接入层）")
    void ocrPrecheckFailureRejectedWith3003AndNoWrite() {
        when(accPort.realnameProfile("1001")).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, LocalDate.of(1990, 1, 1), "张伟华", null));
        when(fingerprint.fingerprint(LICENSE_NO)).thenReturn(HASH);
        when(merchantDao.selectByLicenseNoHash(HASH)).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(9001L);
        when(ocrPrecheck.precheckLicense(anyLong(), anyString()))
                .thenThrow(new CredBusinessException(ErrorCode.LICENSE_FAILED, "证照图像不存在"));

        assertThatThrownBy(() -> service.onboard(auth(), validRequest(), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.LICENSE_FAILED);
        verify(merchantDao, never()).onboard(any(), any(), any());
    }
}