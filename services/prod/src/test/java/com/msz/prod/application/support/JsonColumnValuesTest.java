package com.msz.prod.application.support;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@code item.image_keys} / {@code item.report_keys}（MySQL JSON 列）读取口径的边界分支。
 *
 * <p>补足两点：{@code image_keys} 只接受纯字符串元素、{@code report_keys} 额外接受
 * {@code {"key":..}} 对象；非数组 / 脏 JSON / 非文本元素 / 空串元素都必须「丢弃且不整页失败」，
 * 因为读接口不因单列 JSON 不合法而 500，也不把原始文本回显给客户端。</p>
 */
class JsonColumnValuesTest {

    @Test
    @DisplayName("空值与空白：返回空列表（不当作非法数据）")
    void blankInputsYieldEmptyList() {
        assertThat(JsonColumnValues.imageKeys(null)).isEmpty();
        assertThat(JsonColumnValues.imageKeys("   ")).isEmpty();
        assertThat(JsonColumnValues.reportKeys(null)).isEmpty();
        assertThat(JsonColumnValues.reportKeys("")).isEmpty();
    }

    @Test
    @DisplayName("非数组 / 脏 JSON：解析失败即空列表，不外抛")
    void nonArrayOrBrokenJsonYieldsEmptyList() {
        assertThat(JsonColumnValues.imageKeys("{\"key\":\"a\"}")).isEmpty();
        assertThat(JsonColumnValues.imageKeys("[\"a\",")).isEmpty();
        assertThat(JsonColumnValues.reportKeys("not-json")).isEmpty();
    }

    @Test
    @DisplayName("image_keys：只留非空字符串元素，数字与空白元素丢弃")
    void imageKeysKeepNonBlankTextOnly() {
        assertThat(JsonColumnValues.imageKeys("[\"a/1.jpg\",\"\",\"   \",123,\"b/2.jpg\"]"))
                .containsExactly("a/1.jpg", "b/2.jpg");
    }

    @Test
    @DisplayName("report_keys：对象取 key 字段，缺 key 的对象与纯字符串按各自口径处理")
    void reportKeysAcceptObjectKeyAndPlainText() {
        assertThat(JsonColumnValues.reportKeys(
                "[{\"key\":\"r/1.pdf\",\"expiredAt\":\"2030-01-01T00:00:00Z\"},"
                        + "{\"expiredAt\":\"2030-01-01T00:00:00Z\"},"
                        + "\"r/2.pdf\",7]"))
                .as("对象取 key、缺 key 丢弃、纯字符串原样、数字丢弃")
                .containsExactly("r/1.pdf", "r/2.pdf");
    }

    @Test
    @DisplayName("report_keys 的 allowObjectKey 开关不影响纯字符串元素")
    void imageKeysIgnoreObjectElements() {
        assertThat(JsonColumnValues.imageKeys("[{\"key\":\"a\"}]"))
                .as("image_keys 不认对象元素（design D6 第 5 条只对 report_keys 放宽）")
                .isEmpty();
    }
}