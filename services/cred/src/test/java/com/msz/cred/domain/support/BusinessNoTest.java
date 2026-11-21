package com.msz.cred.domain.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import org.junit.jupiter.api.Test;

/**
 * {@link BusinessNo} 业务号前缀解析/格式化（design D4）：{@code m_123 → 123}、{@code p_456 → 456}、
 * 纯数字可解析，未知前缀/非十进制/空值一律 1002。
 */
class BusinessNoTest {

    @Test
    void formatsMerchantAndPersonNosWithTheirPrefixes() {
        assertThat(BusinessNo.MERCHANT.format(123)).isEqualTo("m_123");
        assertThat(BusinessNo.PERSON.format(456)).isEqualTo("p_456");
    }

    @Test
    void exposesPrefixAndSourceColumn() {
        assertThat(BusinessNo.MERCHANT.prefix()).isEqualTo("m_");
        assertThat(BusinessNo.PERSON.prefix()).isEqualTo("p_");
        assertThat(BusinessNo.MERCHANT.sourceColumn()).isEqualTo("merchant.merchant_id");
        assertThat(BusinessNo.PERSON.sourceColumn()).isEqualTo("person.person_id");
    }

    @Test
    void parsesPrefixedMerchantAndPersonNos() {
        assertThat(BusinessNo.parse("m_123")).isEqualTo(123L);
        assertThat(BusinessNo.parse("p_456")).isEqualTo(456L);
    }

    @Test
    void parsesBareNumericId() {
        assertThat(BusinessNo.parse("123")).isEqualTo(123L);
        assertThat(BusinessNo.parse("0")).isEqualTo(0L);
        assertThat(BusinessNo.parse(" 123 ")).isEqualTo(123L);
    }

    @Test
    void parseRoundTripsEveryFormat() {
        long id = 20260825001L;
        for (BusinessNo kind : BusinessNo.values()) {
            assertThat(BusinessNo.parse(kind.format(id))).isEqualTo(id);
        }
    }

    @Test
    void parsesDigitsWithLeadingZeros() {
        // D4 只要求十进制数值，不约束位数/前导零（er.md 示例数字段是示例值，不是雪花值）。
        assertThat(BusinessNo.parse("m_00123")).isEqualTo(123L);
    }

    @Test
    void parseAsAcceptsMatchingPrefixOrBareNumeric() {
        assertThat(BusinessNo.parseAs(BusinessNo.MERCHANT, "m_123")).isEqualTo(123L);
        assertThat(BusinessNo.parseAs(BusinessNo.MERCHANT, "123")).isEqualTo(123L);
        assertThat(BusinessNo.parseAs(BusinessNo.PERSON, "p_456")).isEqualTo(456L);
    }

    @Test
    void parseAsRejectsMismatchedPrefixWith1002() {
        assertThatThrownBy(() -> BusinessNo.parseAs(BusinessNo.MERCHANT, "p_456"))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }

    @Test
    void parseAsRejectsNullExpectedKind() {
        assertThatThrownBy(() -> BusinessNo.parseAs(null, "m_123"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsUnknownPrefixWith1002() {
        assertInvalid("x_1");
        assertInvalid("q123");
    }

    @Test
    void rejectsNonDecimalDigitsWith1002() {
        assertInvalid("m_abc");
        assertInvalid("p_1a");
        assertInvalid("m_1_2");
    }

    @Test
    void rejectsEmptyOrMissingDigitsWith1002() {
        assertInvalid(null);
        assertInvalid("");
        assertInvalid("   ");
        assertInvalid("m_");
        assertInvalid("p_");
    }

    @Test
    void rejectsNegativeAndOverflowDigitsWith1002() {
        assertInvalid("m_-1");
        assertInvalid("m_99999999999999999999");
    }

    @Test
    void formatRejectsNegativeIdAsProgrammingError() {
        assertThatThrownBy(() -> BusinessNo.MERCHANT.format(-1))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static void assertInvalid(String raw) {
        assertThatThrownBy(() -> BusinessNo.parse(raw))
                .as("parse(%s) 必须抛 1002", raw)
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }
}