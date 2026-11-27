package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 商品号「契约串 ↔ 库内 bigint」的解析边界（{@link ItemIdText}）。
 *
 * <p>形态非法与「查无此商品」对客户端同义（都不暴露库内主键规律），故三条边界
 * （空值、只有前缀、前缀后非数字）必须一律 {@code 3006}，不能落成 {@code 500} 或
 * {@code NumberFormatException}。</p>
 */
class ItemIdTextTest {

    @Test
    @DisplayName("拼装：库内 bigint 对外恒带 item_ 前缀")
    void ofPrefixesId() {
        assertThat(ItemIdText.of(9401L)).isEqualTo("item_9401");
        assertThat(ItemIdText.PREFIX).isEqualTo("item_");
    }

    @Test
    @DisplayName("解析：带前缀与裸数字都接受，去首尾空白")
    void parseAcceptsPrefixedAndBare() {
        assertThat(ItemIdText.parse("item_9401")).isEqualTo(9401L);
        assertThat(ItemIdText.parse(" 9401 ")).isEqualTo(9401L);
    }

    @Test
    @DisplayName("解析：null / 纯空白按 3006 拒绝")
    void parseRejectsNullOrBlank() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> ItemIdText.parse(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(nullRaw.getMessage()).contains("itemId 为空");

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> ItemIdText.parse("   "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    @DisplayName("解析：只有前缀（去掉后为空）按形态非法拒绝")
    void parseRejectsPrefixOnly() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> ItemIdText.parse("item_"), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("itemId 形态非法");
    }

    @Test
    @DisplayName("解析：前缀后非数字按形态非法拒绝，不透出 NumberFormatException")
    void parseRejectsNonNumeric() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> ItemIdText.parse("item_abc"), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("itemId 形态非法").contains("item_abc");
    }
}