package com.msz.cred.controller.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import java.util.List;
import java.util.function.ToLongFunction;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * {@link CredRequests} 三个业务号入口（design D4）：{@code merchantId}/{@code personId} 前缀必须匹配，
 * {@code subjectId} 三种形态全收；非法形态一律 1002。
 */
class CredRequestsBusinessNoTest {

    /** 三个解析入口（行为一致性断言用）。 */
    private static final List<ToLongFunction<String>> ALL_PARSERS = List.of(
            CredRequests::merchantId, CredRequests::personId, CredRequests::subjectId);

    @Test
    void merchantIdAcceptsMerchantPrefixOrBareDigits() {
        assertThat(CredRequests.merchantId("m_123")).isEqualTo(123L);
        assertThat(CredRequests.merchantId("123")).isEqualTo(123L);
        assertThat(CredRequests.merchantId(" m_00123 ")).isEqualTo(123L);
    }

    @Test
    void personIdAcceptsPersonPrefixOrBareDigits() {
        assertThat(CredRequests.personId("p_456")).isEqualTo(456L);
        assertThat(CredRequests.personId("456")).isEqualTo(456L);
        assertThat(CredRequests.personId(" p_00456 ")).isEqualTo(456L);
    }

    @Test
    void subjectIdAcceptsMerchantPersonPrefixAndBareDigits() {
        assertThat(CredRequests.subjectId("m_123")).isEqualTo(123L);
        assertThat(CredRequests.subjectId("p_456")).isEqualTo(456L);
        assertThat(CredRequests.subjectId("789")).isEqualTo(789L);
        assertThat(CredRequests.subjectId(" p_00456 ")).isEqualTo(456L);
    }

    @Test
    void prefixedChecksRejectMismatchedPrefixWith1002() {
        assertInvalid(CredRequests::merchantId, "p_456");
        assertInvalid(CredRequests::personId, "m_123");
    }

    @ParameterizedTest
    @ValueSource(strings = {"x_123", "m_abc", "m_", "p_99999999999999999999"})
    void allParsersRejectMalformedValuesWith1002(String raw) {
        for (ToLongFunction<String> parser : ALL_PARSERS) {
            assertInvalid(parser, raw);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "q123", "m_-1", "m_1_2"})
    void allParsersRejectBlankOrNonDecimalValuesWith1002(String raw) {
        for (ToLongFunction<String> parser : ALL_PARSERS) {
            assertInvalid(parser, raw);
        }
    }

    @Test
    void allParsersRejectNullWith1002() {
        for (ToLongFunction<String> parser : ALL_PARSERS) {
            assertInvalid(parser, null);
        }
    }

    @Test
    void allParsersAgreeOnBareDigits() {
        for (ToLongFunction<String> parser : ALL_PARSERS) {
            assertThat(parser.applyAsLong("20260825001")).isEqualTo(20260825001L);
        }
    }

    private static void assertInvalid(ToLongFunction<String> parser, String raw) {
        assertThatThrownBy(() -> parser.applyAsLong(raw))
                .as("入参 %s 必须抛 1002", raw)
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }
}