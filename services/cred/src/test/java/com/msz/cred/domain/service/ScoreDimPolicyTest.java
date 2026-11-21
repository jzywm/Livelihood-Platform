package com.msz.cred.domain.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.service.ScoreDimPolicy.DimValue;
import com.msz.cred.domain.support.CredBusinessException;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link ScoreDimPolicy} 单测：M1 两维权重权威常量、两维视图 ↔ {@code dims} JSON 互转、解析失败 5001。
 *
 * <p>本类同时固定「权重和为 1」这一验收口径（spec「dims 含基础合规与经营行为两项且权重和为 1」），
 * 后续任何调用方改字面量都会在这里红灯。</p>
 */
class ScoreDimPolicyTest {

    private static final BigDecimal TOTAL = new BigDecimal("90");

    @Test
    @DisplayName("M1 两维权重：基础合规 0.6 + 经营行为 0.4，权重和恰为 1")
    void twoDimWeightsSumToOne() {
        assertThat(ScoreDimPolicy.BASIC_COMPLIANCE).isEqualTo("基础合规");
        assertThat(ScoreDimPolicy.BUSINESS_CONDUCT).isEqualTo("经营行为");
        assertThat(ScoreDimPolicy.BASIC_COMPLIANCE_WEIGHT).isEqualByComparingTo("0.6");
        assertThat(ScoreDimPolicy.BUSINESS_CONDUCT_WEIGHT).isEqualByComparingTo("0.4");
        assertThat(ScoreDimPolicy.weightSum()).isEqualByComparingTo(BigDecimal.ONE);
        assertThat(ScoreDimPolicy.isBalanced()).isTrue();
    }

    @Test
    @DisplayName("两维视图：恰好两项，名称/权重/分数逐项正确")
    void twoDimsCarriesBothDimensions() {
        List<DimValue> dims = ScoreDimPolicy.twoDims(TOTAL);

        assertThat(dims).hasSize(2);
        assertThat(dims.get(0).name()).isEqualTo(ScoreDimPolicy.BASIC_COMPLIANCE);
        assertThat(dims.get(0).weight()).isEqualByComparingTo("0.6");
        assertThat(dims.get(0).score()).isEqualByComparingTo("90");
        assertThat(dims.get(1).name()).isEqualTo(ScoreDimPolicy.BUSINESS_CONDUCT);
        assertThat(dims.get(1).weight()).isEqualByComparingTo("0.4");
        assertThat(dims.get(1).score()).isEqualByComparingTo("90");
        assertThat(dims.stream().map(DimValue::weight).reduce(BigDecimal.ZERO, BigDecimal::add))
                .isEqualByComparingTo(BigDecimal.ONE);
    }

    @Test
    @DisplayName("默认 JSON：两维往返不丢字段，权重和仍为 1")
    void defaultDimsJsonRoundTrips() {
        String json = ScoreDimPolicy.defaultDimsJson(TOTAL);

        assertThat(json).startsWith("[").endsWith("]");
        assertThat(json).contains("\"name\":\"基础合规\"").contains("\"weight\":0.6");
        List<DimValue> parsed = ScoreDimPolicy.parseDims(json);
        assertThat(parsed).hasSize(2);
        assertThat(parsed.get(0).name()).isEqualTo(ScoreDimPolicy.BASIC_COMPLIANCE);
        assertThat(parsed.get(0).weight()).isEqualByComparingTo("0.6");
        assertThat(parsed.get(0).score()).isEqualByComparingTo("90");
        assertThat(parsed.get(1).name()).isEqualTo(ScoreDimPolicy.BUSINESS_CONDUCT);
        assertThat(parsed.get(1).weight()).isEqualByComparingTo("0.4");
        assertThat(parsed.stream().map(DimValue::weight).reduce(BigDecimal.ZERO, BigDecimal::add))
                .isEqualByComparingTo(BigDecimal.ONE);
    }

    @Test
    @DisplayName("toJson：weight 为空时省略该键（契约 weight 非必填）")
    void toJsonOmitsAbsentWeight() {
        String json = ScoreDimPolicy.toJson(List.of(new DimValue("口碑", null, new BigDecimal("88"))));

        assertThat(json).isEqualTo("[{\"name\":\"口碑\",\"score\":88}]");
        assertThat(ScoreDimPolicy.parseDims(json).get(0).weight()).isNull();
    }

    @Test
    @DisplayName("parseDims：null / 空白 / 空数组表示未写入，返回空列表")
    void parseDimsTreatsBlankAsEmpty() {
        assertThat(ScoreDimPolicy.parseDims(null)).isEmpty();
        assertThat(ScoreDimPolicy.parseDims("  ")).isEmpty();
        assertThat(ScoreDimPolicy.parseDims("[]")).isEmpty();
        assertThat(ScoreDimPolicy.parseDims("[ ]")).isEmpty();
    }

    @Test
    @DisplayName("parseDims：供应商四维同样可解析（TRACE 回写口径）")
    void parseDimsSupportsFourDimensions() {
        String json = "[{\"name\":\"资质\",\"weight\":0.3,\"score\":80},"
                + "{\"name\":\"履约\",\"weight\":0.3,\"score\":90},"
                + "{\"name\":\"口碑\",\"weight\":0.3,\"score\":85},"
                + "{\"name\":\"贡献\",\"weight\":0.1,\"score\":70}]";

        List<DimValue> dims = ScoreDimPolicy.parseDims(json);

        assertThat(dims).hasSize(4);
        assertThat(dims.get(3).name()).isEqualTo("贡献");
        assertThat(dims.get(3).weight()).isEqualByComparingTo("0.1");
    }

    @Test
    @DisplayName("parseDims：非法 JSON / 缺 name 或 score → 5001（不静默丢字段）")
    void parseDimsRejectsMalformedJson() {
        for (String malformed : List.of("not-json", "{\"name\":\"基础合规\"}", "[{}]",
                "[{\"name\":\"基础合规\"}]", "[{\"score\":90}]")) {
            assertThatThrownBy(() -> ScoreDimPolicy.parseDims(malformed))
                    .as("入参 %s 应判解析失败", malformed)
                    .isInstanceOfSatisfying(CredBusinessException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.DB_ERROR));
        }
    }

    @Test
    @DisplayName("parseDims：JSON 字符串转义可还原（名称含引号/反斜杠）")
    void parseDimsUnescapesNames() {
        String json = "[{\"name\":\"合规\\\"A\\\"\\\\B\",\"weight\":1,\"score\":100}]";

        assertThat(ScoreDimPolicy.parseDims(json).get(0).name()).isEqualTo("合规\"A\"\\B");
    }

    @Test
    @DisplayName("toJson / twoDims：null 入参按编程错误拒绝")
    void nullArgumentsRejected() {
        assertThatThrownBy(() -> ScoreDimPolicy.toJson(null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ScoreDimPolicy.twoDims(null))
                .isInstanceOf(IllegalArgumentException.class);
    }
}