package com.msz.prod.application.inquiry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.domain.support.ProdBusinessException;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 询价规则（{@link InquiryRules}）的边界分支：空白入参、列宽上限、契约外状态值。
 *
 * <p>这些分支对应契约里明确写死的 400 与「数据异常显式失败」：</p>
 * <ul>
 *   <li>{@code content} 纯空白按 {@code 1002}、超 1000 按 {@code 1003}；恰好 1000 字放行；</li>
 *   <li>{@code quantity}/{@code budget} 纯空白归一为 {@code null}，超 100 按 {@code 1003}；</li>
 *   <li>收件箱 {@code status} 纯空白不过滤、枚举外按 {@code 1003}；</li>
 *   <li>库内状态收敛：空值 → {@code PENDING}，契约外取值不静默改造（列是 ENUM，出现即为数据异常）。</li>
 * </ul>
 */
class InquiryRulesTest {

    @Test
    @DisplayName("content：null 与纯空白都按 1002 拒绝（不落库）")
    void contentRejectsBlank() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> InquiryRules.requireContent(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> InquiryRules.requireContent("   "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(blankRaw.getMessage()).contains("content 必填");
    }

    @Test
    @DisplayName("content：恰好 1000 字放行，1001 字按 1003 拒绝")
    void contentRespectsColumnWidth() {
        String exactly = "询".repeat(InquiryRules.MAX_CONTENT_LENGTH);
        assertThat(InquiryRules.requireContent(exactly)).isEqualTo(exactly);

        ProdBusinessException tooLong = catchThrowableOfType(
                () -> InquiryRules.requireContent("询".repeat(InquiryRules.MAX_CONTENT_LENGTH + 1)),
                ProdBusinessException.class);
        assertThat(tooLong).isNotNull();
        assertThat(tooLong.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(tooLong.getMessage()).contains("content 超过 1000 字");
    }

    @Test
    @DisplayName("optionalText：空白归一为 null，去空白后超列宽按 1003 拒绝")
    void optionalTextNormalisesAndCaps() {
        assertThat(InquiryRules.optionalText(null, "quantity")).isNull();
        assertThat(InquiryRules.optionalText("   ", "budget")).isNull();
        assertThat(InquiryRules.optionalText("  200 公斤 ", "quantity")).isEqualTo("200 公斤");

        ProdBusinessException tooLong = catchThrowableOfType(
                () -> InquiryRules.optionalText("x".repeat(InquiryRules.MAX_OPTION_LENGTH + 1), "budget"),
                ProdBusinessException.class);
        assertThat(tooLong).isNotNull();
        assertThat(tooLong.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(tooLong.getMessage()).contains("budget 超过 100 字");
    }

    @Test
    @DisplayName("optionalId：空白视为未提供")
    void optionalIdTreatsBlankAsAbsent() {
        assertThat(InquiryRules.optionalId(null)).isNull();
        assertThat(InquiryRules.optionalId("  ")).isNull();
        assertThat(InquiryRules.optionalId(" item_9401 ")).isEqualTo("item_9401");
    }

    @Test
    @DisplayName("status 筛选：空白不过滤、大小写归一、枚举外 1003")
    void statusFilterNormalisation() {
        assertThat(InquiryRules.normalizeStatusFilter(null)).isNull();
        assertThat(InquiryRules.normalizeStatusFilter("   ")).isNull();
        assertThat(InquiryRules.normalizeStatusFilter(" responded ")).isEqualTo(InquiryRules.RESPONDED);

        ReadFailureException failure = catchThrowableOfType(
                () -> InquiryRules.normalizeStatusFilter("CLOSED"), ReadFailureException.class);
        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_RANGE);
    }

    @Test
    @DisplayName("canonicalStatus：空值缺省 PENDING，契约外取值显式失败而非静默改造")
    void canonicalStatusCollapsesStoredValue() {
        assertThat(InquiryRules.canonicalStatus(null)).isEqualTo(InquiryRules.PENDING);
        assertThat(InquiryRules.canonicalStatus("   ")).isEqualTo(InquiryRules.PENDING);
        assertThat(InquiryRules.canonicalStatus("responded")).isEqualTo(InquiryRules.RESPONDED);

        IllegalStateException failure = catchThrowableOfType(
                () -> InquiryRules.canonicalStatus("CLOSED"), IllegalStateException.class);
        assertThat(failure).isNotNull();
        assertThat(failure.getMessage()).contains("inquiry.status 契约外取值").contains("CLOSED");
    }

    @Test
    @DisplayName("respondedAtOf：只有 RESPONDED 回填应答时间，PENDING 恒空（即使库内有脏值）")
    void respondedAtOnlyForResponded() {
        Instant answeredAt = Instant.parse("2026-11-20T10:00:00Z");
        assertThat(InquiryRules.respondedAtOf(InquiryRules.RESPONDED, answeredAt)).isEqualTo(answeredAt);
        assertThat(InquiryRules.respondedAtOf(InquiryRules.PENDING, answeredAt)).isNull();
        assertThat(InquiryRules.respondedAtOf(InquiryRules.RESPONDED, null)).isNull();
    }
}