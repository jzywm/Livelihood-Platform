package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.AgeGateResult;
import com.msz.cred.pojo.dto.AgeGateRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * CRED-09 禁购标记（{@link MerchantAgeGateService}）单测：本人 / 监管 / 他人（2002）/ 未入驻（3005）。
 */
class MerchantAgeGateServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);

    private MerchantDao merchantDao;
    private MerchantAgeGateService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        service = new MerchantAgeGateService(merchantDao);
    }

    private static AuthContext auth(String accountId, Role role) {
        return new AuthContext(accountId, role, false, null);
    }

    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(9001L);
        merchant.setAccountId(1001L);
        merchant.setCategory("网吧");
        return merchant;
    }

    @Test
    @DisplayName("商户本人打标记：写 age_gate_restricted=1 与标记时间，返回 AgeGateResult")
    void ownerMarksRestricted() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        AgeGateResult result = service.update(auth("1001", Role.MERCHANT), 9001L,
                new AgeGateRequest(true), NOW);

        verify(merchantDao).updateAgeGate(9001L, true, NOW);
        assertThat(result.restricted()).isTrue();
        assertThat(result.updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("监管可代改（豁免本人校验）")
    void regulatorCanMark() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        AgeGateResult result = service.update(auth("9002", Role.REGULATOR), 9001L,
                new AgeGateRequest(false), NOW);

        verify(merchantDao).updateAgeGate(9001L, false, NOW);
        assertThat(result.restricted()).isFalse();
    }

    @Test
    @DisplayName("他人（既非本人也非监管）→ 2002，不写库")
    void strangerRejectedWith2002() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.update(auth("2002", Role.MERCHANT), 9001L,
                new AgeGateRequest(true), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.FORBIDDEN);
        verify(merchantDao, never()).updateAgeGate(org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyBoolean(), org.mockito.ArgumentMatchers.any());
    }

    @Test
    @DisplayName("商户未入驻 → 3005")
    void missingMerchantRejectedWith3005() {
        when(merchantDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.update(auth("1001", Role.MERCHANT), 9001L,
                new AgeGateRequest(true), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.MERCHANT_NOT_ONBOARDED);
    }

    @Test
    @DisplayName("restricted 缺省 → 1001")
    void missingRestrictedRejectedWith1001() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.update(auth("1001", Role.MERCHANT), 9001L,
                new AgeGateRequest(null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_MISSING);
    }
}