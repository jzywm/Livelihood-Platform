package com.msz.profile.application.merchant;

import com.msz.profile.application.port.CredMerchantArchive;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.pojo.vo.MerchantFeatureView;
import com.msz.profile.pojo.vo.MerchantProfileView;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 商铺画像装配（任务 7.2）：CRED 快照 → {@code features[]} + {@code riskLevel}，不做任何持久化。
 *
 * <p><b>特征只取 CRED 档案实际给的字段</b>（{@code MerchantArchive}）：经营品类、脱敏证照号、
 * 证照有效期、好评率、投诉率、处罚记录、抽检结果、异常标签；信用分单独作为特征「信用」并来自
 * {@code GET /cred/scores/{subjectId}}。CRED 契约没有卫生状况 / 溯源 / 后厨字段，故<b>不编造</b>
 * 这三类特征（design D7「五类特征中的卫生 / 溯源无源」）。</p>
 *
 * <p><b>缺失项如实标注</b>：可空标量缺失 → {@code "unknown"}；列表型字段缺失/为空 →
 * {@code "无"}（处罚、异常标签）或 {@code "无记录"}（抽检：没有记录不等于抽检通过）。</p>
 *
 * <p><b>riskLevel 只由信用分派生</b>：{@code HIGH < 60}、{@code MEDIUM 60~79}、{@code LOW ≥ 80}；
 * 信用分缺失 → {@code UNKNOWN}，<b>不得默认 LOW</b>，更不得自行补一个分数（C8）。</p>
 *
 * <p><b>来源可查</b>：档案类特征标 {@code A-02}（CRED 一店一档聚合，即被调接口），信用类特征标
 * {@code A-07}（CRED 信用分构成查询）。</p>
 *
 * <p>纯静态装配：不查库、不写库、无实例状态。</p>
 */
final class MerchantProfileAssembler {

    /** 契约 {@code MerchantProfileResult.riskLevel} 的分档值（信用分在 &lt; 60）。 */
    static final String RISK_HIGH = "HIGH";

    /** 信用分 60~79。 */
    static final String RISK_MEDIUM = "MEDIUM";

    /** 信用分 ≥ 80。 */
    static final String RISK_LOW = "LOW";

    /** 信用分缺失（CRED 无该主体信用分记录）——不默认 LOW。 */
    static final String RISK_UNKNOWN = "UNKNOWN";

    /** 来源功能点：CRED 一店一档聚合（{@code GET /cred/merchants/{merchantId}}）。 */
    static final String SOURCE_MERCHANT_ARCHIVE = "A-02";

    /** 来源功能点：CRED 信用分构成查询（{@code GET /cred/scores/{subjectId}}）。 */
    static final String SOURCE_CREDIT_SCORE = "A-07";

    /** 缺失项标注（契约 {@code MerchantFeature.value} 是字符串，不能为 null）。 */
    static final String UNKNOWN_VALUE = "unknown";

    /** 处罚 / 异常标签的「确实没有」标注。 */
    static final String NONE_VALUE = "无";

    /** 抽检的「没有记录」标注（不等于抽检通过，不编造结论）。 */
    static final String NO_RECORD_VALUE = "无记录";

    /** HIGH / MEDIUM 的分界（60 属于 MEDIUM）。 */
    private static final BigDecimal MEDIUM_LOWER_BOUND = new BigDecimal("60");

    /** MEDIUM / LOW 的分界（80 属于 LOW）。 */
    private static final BigDecimal LOW_LOWER_BOUND = new BigDecimal("80");

    private MerchantProfileAssembler() {
    }

    /**
     * 装配商铺画像视图。
     *
     * @param snapshot CRED 快照（档案非空；信用分可空）
     * @return 契约视图 {@link MerchantProfileView}
     */
    static MerchantProfileView assemble(CredMerchantSnapshot snapshot) {
        CredMerchantArchive archive = snapshot.archive();
        BigDecimal creditScore = snapshot.creditScore();
        List<MerchantFeatureView> features = new ArrayList<>();
        features.add(feature("商铺信息", "经营品类", text(archive.category())));
        features.add(feature("商铺信息", "营业执照号（脱敏）", text(archive.licenseNo())));
        features.add(feature("商铺信息", "营业执照有效期至", text(archive.licenseValidTo())));
        features.add(feature("购买者评价", "好评率", percent(archive.reviewRate())));
        features.add(feature("购买者评价", "投诉率", percent(archive.complaintRate())));
        features.add(feature("风险", "处罚记录", joined(archive.punishments(), NONE_VALUE)));
        features.add(feature("风险", "抽检结果", joined(archive.inspections(), NO_RECORD_VALUE)));
        features.add(feature("风险", "异常标签", joined(archive.anomalyTags(), NONE_VALUE)));
        features.add(creditFeature(
                creditScore == null ? UNKNOWN_VALUE : creditScore.toPlainString()));
        return new MerchantProfileView(
                archive.merchantId(),
                text(archive.name()),
                List.copyOf(features),
                creditScore,
                riskLevel(creditScore),
                updatedAt(snapshot));
    }

    /**
     * 信用分 → 风险等级（契约分档：{@code HIGH < 60}、{@code MEDIUM 60~79}、{@code LOW ≥ 80}）。
     *
     * @param creditScore CRED 信用分（可空）
     * @return 分档值；{@code null} → {@link #RISK_UNKNOWN}（不默认 LOW）
     */
    static String riskLevel(BigDecimal creditScore) {
        if (creditScore == null) {
            return RISK_UNKNOWN;
        }
        if (creditScore.compareTo(MEDIUM_LOWER_BOUND) < 0) {
            return RISK_HIGH;
        }
        if (creditScore.compareTo(LOW_LOWER_BOUND) < 0) {
            return RISK_MEDIUM;
        }
        return RISK_LOW;
    }

    /**
     * 画像时间：优先 CRED 信用分的 {@code updatedAt}（CRED 档案契约没有更新时间字段）；
     * 信用分缺失时用本次读时时刻，如实表示「读时派生」，不伪装成 CRED 的更新时间。
     */
    private static String updatedAt(CredMerchantSnapshot snapshot) {
        String scoreUpdatedAt = trimToNull(snapshot.scoreUpdatedAt());
        return scoreUpdatedAt != null ? scoreUpdatedAt : Instant.now().toString();
    }

    private static MerchantFeatureView feature(String dimension, String name, String value) {
        return new MerchantFeatureView(dimension, name + "：" + value, SOURCE_MERCHANT_ARCHIVE);
    }

    /** 信用维度的来源是 A-07，与档案类特征区分（来源可查）。 */
    private static MerchantFeatureView creditFeature(String value) {
        return new MerchantFeatureView("信用", "信用分：" + value, SOURCE_CREDIT_SCORE);
    }

    /** 文本：空白 → {@code unknown}（缺失项标注，不臆造）。 */
    private static String text(String raw) {
        String value = trimToNull(raw);
        return value == null ? UNKNOWN_VALUE : value;
    }

    /** 比率 0~1 → 百分比文本（{@code 0.95 → 95%}）；缺失 → {@code unknown}。 */
    private static String percent(BigDecimal rate) {
        if (rate == null) {
            return UNKNOWN_VALUE;
        }
        return rate.multiply(BigDecimal.valueOf(100))
                .stripTrailingZeros()
                .toPlainString() + "%";
    }

    /** 列表 → 「；」连接文本；缺失或为空 → 给定标注（不编造条目）。 */
    private static String joined(List<String> values, String emptyText) {
        if (values == null) {
            return emptyText;
        }
        List<String> present = values.stream()
                .filter(value -> value != null && !value.isBlank())
                .map(String::trim)
                .toList();
        return present.isEmpty() ? emptyText : String.join("；", present);
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}