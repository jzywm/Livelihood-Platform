package com.msz.cred.domain.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.cred.domain.model.CertStatus;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/**
 * {@link CertificatePolicy} 边界：已过期、恰好到期当天、29/30/31 天、空 {@code valid_to}（design D9）。
 */
class CertificatePolicyTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 21);

    @Test
    void expiredWhenValidToIsYesterday() {
        assertThat(CertificatePolicy.statusOf(TODAY.minusDays(1), TODAY)).isEqualTo(CertStatus.EXPIRED);
    }

    @Test
    void expiringOnTheExpiryDayItself() {
        assertThat(CertificatePolicy.statusOf(TODAY, TODAY)).isEqualTo(CertStatus.EXPIRING);
    }

    @Test
    void expiringAtTwentyNineDays() {
        assertThat(CertificatePolicy.statusOf(TODAY.plusDays(29), TODAY)).isEqualTo(CertStatus.EXPIRING);
    }

    @Test
    void expiringAtThirtyDaysBoundary() {
        assertThat(CertificatePolicy.statusOf(TODAY.plusDays(CertificatePolicy.EXPIRING_DAYS), TODAY))
                .isEqualTo(CertStatus.EXPIRING);
    }

    @Test
    void validAtThirtyOneDays() {
        assertThat(CertificatePolicy.statusOf(TODAY.plusDays(31), TODAY)).isEqualTo(CertStatus.VALID);
    }

    @Test
    void validWhenValidToIsNull() {
        assertThat(CertificatePolicy.statusOf(null, TODAY)).isEqualTo(CertStatus.VALID);
    }

    @Test
    void expiringThresholdIsThirtyDaysPendingErSectionFiveSeven() {
        assertThat(CertificatePolicy.EXPIRING_DAYS).isEqualTo(30);
    }

    @Test
    void rejectsNullToday() {
        assertThatThrownBy(() -> CertificatePolicy.statusOf(TODAY, null))
                .isInstanceOf(NullPointerException.class);
    }
}