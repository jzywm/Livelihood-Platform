package com.msz.cred.domain.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * {@link MaskingPolicy} 三个样例逐字 + 单字名 / 空串 / 短证件号 / 超长证件号边界（R-03、design D5）。
 */
class MaskingPolicyTest {

    @Test
    void masksTwoCharacterNameVerbatim() {
        assertThat(MaskingPolicy.maskName("张三")).isEqualTo("张*");
    }

    @Test
    void masksThreeCharacterNameVerbatim() {
        assertThat(MaskingPolicy.maskName("李伟华")).isEqualTo("李*华");
    }

    @Test
    void masksLicenseNoVerbatim() {
        assertThat(MaskingPolicy.maskCredentialNo("91130100ABCDEFGHIJ")).isEqualTo("91130100**********");
    }

    @Test
    void masksSingleCharacterNameEntirely() {
        assertThat(MaskingPolicy.maskName("张")).isEqualTo("*");
    }

    @Test
    void masksLongerNameKeepingFirstAndLast() {
        assertThat(MaskingPolicy.maskName("欧阳娜娜")).isEqualTo("欧**娜");
    }

    @Test
    void emptyAndNullNamesStayEmptyAndNull() {
        assertThat(MaskingPolicy.maskName("")).isEmpty();
        assertThat(MaskingPolicy.maskName(null)).isNull();
    }

    @Test
    void credentialOfExactlyVisiblePrefixLengthIsFullyMasked() {
        assertThat(MaskingPolicy.maskCredentialNo("91130100")).isEqualTo("********");
    }

    @Test
    void shortCredentialIsFullyMasked() {
        assertThat(MaskingPolicy.maskCredentialNo("12345")).isEqualTo("*****");
    }

    @Test
    void oneCharacterLongerThanPrefixKeepsPrefixOnly() {
        assertThat(MaskingPolicy.maskCredentialNo("911301001")).isEqualTo("91130100*");
    }

    @Test
    void overlongCredentialKeepsOnlyTheFirstEightCharacters() {
        String overlong = "9".repeat(30);
        assertThat(MaskingPolicy.maskCredentialNo(overlong)).isEqualTo("9".repeat(8) + "*".repeat(22));
    }

    @Test
    void emptyAndNullCredentialsStayEmptyAndNull() {
        assertThat(MaskingPolicy.maskCredentialNo("")).isEmpty();
        assertThat(MaskingPolicy.maskCredentialNo(null)).isNull();
    }

    @Test
    void visiblePrefixConstantIsEight() {
        assertThat(MaskingPolicy.CREDENTIAL_VISIBLE_PREFIX).isEqualTo(8);
    }
}