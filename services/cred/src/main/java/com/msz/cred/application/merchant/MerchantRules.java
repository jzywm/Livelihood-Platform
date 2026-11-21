package com.msz.cred.application.merchant;

import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 商户档案的两条「字典未定档」判定口径（集中在此，便于定档后单点修改）。
 *
 * <p><b>1. 娱乐/网吧类目</b>（CRED-08：非娱乐/网吧类目标注禁入承诺 → 3007）：<br>
 * {@code er.md} §6.1 的 {@code category} 是自由文本，平台<b>没有</b>类目枚举字典（口径 P-21），
 * 「娱乐场所/网吧」的关键词表也无定档出处。本类按最保守方式实现：类目文本包含
 * {@link #ENTERTAINMENT_KEYWORDS} 任一关键词即视为娱乐/网吧类，否则拒绝标注。
 * <b>TODO(P-xx)</b>：关键词表待父 agent 与业务定档（含「游艺娱乐」「歌舞娱乐」「网咖」等同义词），
 * 定档后只改本常量。</p>
 *
 * <p><b>2. 档案维护销警</b>（CRED-05：清除 {@code anomaly_tags} 中已修复项）：<br>
 * {@code er.md} §7.2 只说「异常标记随档案维护自动销警」，<b>没有</b>「哪些标记因哪类更新而修复」的
 * 映射。本类按最保守方式实现：证照图像更新（{@code licenseImageKey}/{@code permitImageKey}）只销
 * 证照类标记 {@link #CERT_ANOMALY_TAGS}，投诉类标记（投诉激增）保留——投诉是否修复取决于投诉侧，
 * 不由档案维护决定。<b>TODO(P-xx)</b>：标记字典与销警映射待父 agent 裁决，定档后只改本常量。</p>
 */
final class MerchantRules {

    /** 娱乐/网吧类目的识别关键词（保守初值，TODO(P-xx) 待定档）。 */
    static final Set<String> ENTERTAINMENT_KEYWORDS = Set.of("娱乐", "网吧");

    /** 证照类异常标记（档案维护更新证照图像时可销警，TODO(P-xx) 待定档）。 */
    static final Set<String> CERT_ANOMALY_TAGS = Set.of("证照临期", "年检");

    private MerchantRules() {
    }

    /** 是否娱乐/网吧类目（空白类目一律 false：无类目即不能认定属该类）。 */
    static boolean isEntertainment(String category) {
        if (category == null || category.isBlank()) {
            return false;
        }
        String normalized = category.trim().toUpperCase(Locale.ROOT);
        for (String keyword : ENTERTAINMENT_KEYWORDS) {
            if (normalized.contains(keyword)) {
                return true;
            }
        }
        return false;
    }

    /** 去掉证照类异常标记，保留其余（顺序保持不变，便于留痕比对）。 */
    static List<String> clearCertAnomalyTags(List<String> tags) {
        return tags.stream().filter(tag -> !CERT_ANOMALY_TAGS.contains(tag)).toList();
    }
}