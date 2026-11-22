package com.msz.profile.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.application.port.CredMerchantArchive;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.pojo.vo.MerchantProfileView;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * 商铺画像派生口径的纯单元用例（任务 7.2，design D7）。
 *
 * <p>覆盖 {@code riskLevel} 的三个阈值边界（{@code HIGH < 60} / {@code MEDIUM 60~79} /
 * {@code LOW ≥ 80}）与信用分缺失 {@code UNKNOWN}；以及特征聚合「只取 CRED 可得字段、缺失标
 * unknown、不编造卫生/溯源」的口径。不连库、不起 HTTP。</p>
 */
class MerchantProfileAssemblerTest {

    @ParameterizedTest(name = "[{index}] score={0} → {1}")
    @CsvSource({
        "59.99, HIGH",
        "0, HIGH",
        "60, MEDIUM",
        "60.01, MEDIUM",
        "79.99, MEDIUM",
        "80, LOW",
        "100, LOW"
    })
    @DisplayName("7.2 riskLevel 只由信用分阈值派生：HIGH < 60 / MEDIUM 60~79 / LOW >= 80")
    void riskLevelFollowsCreditScoreThresholds(String score, String expected) {
        assertThat(MerchantProfileAssembler.riskLevel(new BigDecimal(score))).isEqualTo(expected);
    }

    @Test
    @DisplayName("7.2 信用分缺失 → UNKNOWN，不默认 LOW")
    void missingScoreIsUnknownNotLow() {
        assertThat(MerchantProfileAssembler.riskLevel(null)).isEqualTo("UNKNOWN");
    }

    @Test
    @DisplayName("7.2 特征聚合：只含 CRED 可得维度，缺失项标 unknown / 无记录，不编造卫生与溯源")
    void aggregatesOnlyFieldsCredActuallyProvides() {
        CredMerchantSnapshot snapshot = new CredMerchantSnapshot(
                new CredMerchantArchive("m_1", "张*饭馆", "餐饮", null, null,
                        null, null, null, null, null),
                null,
                null);

        MerchantProfileView view = MerchantProfileAssembler.assemble(snapshot);

        assertThat(view.riskLevel()).isEqualTo("UNKNOWN");
        assertThat(view.creditScore()).isNull();
        assertThat(view.features())
                .extracting(feature -> feature.dimension() + "/" + feature.value() + "/" + feature.source())
                .containsExactly(
                        "商铺信息/经营品类：餐饮/A-02",
                        "商铺信息/营业执照号（脱敏）：unknown/A-02",
                        "商铺信息/营业执照有效期至：unknown/A-02",
                        "购买者评价/好评率：unknown/A-02",
                        "购买者评价/投诉率：unknown/A-02",
                        "风险/处罚记录：无/A-02",
                        "风险/抽检结果：无记录/A-02",
                        "风险/异常标签：无/A-02",
                        "信用/信用分：unknown/A-07");
        assertThat(view.features())
                .extracting(feature -> feature.dimension())
                .as("CRED 契约没有卫生状况 / 溯源字段，因此不得出现这两类维度")
                .doesNotContain("卫生状况", "溯源");
    }

    @Test
    @DisplayName("7.2 列表特征按「；」连接；货币/字符串原样，比率转百分比")
    void joinsListFeaturesAndFormatsRates() {
        MerchantProfileView view = MerchantProfileAssembler.assemble(new CredMerchantSnapshot(
                new CredMerchantArchive("m_1", "张*饭馆", "餐饮", "91130100**********", "2030-12-31",
                        List.of("警告一次", "罚款 200 元"), List.of("抽检通过", "抽检合格"),
                        new BigDecimal("0.015"), new BigDecimal("0.955"), List.of("证照临期", "投诉激增")),
                new BigDecimal("79.5"),
                "2026-11-01T10:00:00Z"));

        assertThat(view.riskLevel()).isEqualTo("MEDIUM");
        assertThat(view.updatedAt()).isEqualTo("2026-11-01T10:00:00Z");
        assertThat(view.features()).extracting(feature -> feature.value())
                .contains(
                        "处罚记录：警告一次；罚款 200 元",
                        "抽检结果：抽检通过；抽检合格",
                        "异常标签：证照临期；投诉激增",
                        "好评率：95.5%",
                        "投诉率：1.5%",
                        "信用分：79.5");
    }
}