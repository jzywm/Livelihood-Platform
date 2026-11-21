package com.msz.cred.application.score;

import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.BusinessNo;

/**
 * 信用分主体号的解析与格式化（应用层私有工具）。
 *
 * <p><b>前缀只用于路由解析</b>（design D4）：{@code m_} → 商户、{@code p_} → 人员；纯数字不推断类型，
 * 由调用方按 {@code credit_score.subject_type} 的实际行定位。前缀的唯一出处仍是
 * {@link BusinessNo}，本类不复制字面量。</p>
 *
 * <p><b>输出口径</b>：{@code MERCHANT} 用 {@code m_}、{@code PERSON} 用 {@code p_}（防 JS 大数精度，
 * er.md §5.4）；{@code SUPPLIER} 是 TRACE 的 {@code supplier_id}，本服务不重新发号也不加前缀，
 * 原样输出十进制。</p>
 */
final class ScoreSubjects {

    private ScoreSubjects() {
    }

    /**
     * 入参前缀 → 主体类型；无前缀（纯数字）返回 {@code null}，表示「按实际行定位」。
     *
     * @param subjectNo 契约路径入参（可带首尾空白）
     */
    static SubjectType prefixTypeOf(String subjectNo) {
        if (subjectNo == null) {
            return null;
        }
        String trimmed = subjectNo.trim();
        if (trimmed.startsWith(BusinessNo.MERCHANT.prefix())) {
            return SubjectType.MERCHANT;
        }
        if (trimmed.startsWith(BusinessNo.PERSON.prefix())) {
            return SubjectType.PERSON;
        }
        return null;
    }

    /**
     * 主体号 → 库内 {@code credit_score.subject_id}。
     *
     * @throws com.msz.cred.domain.support.CredBusinessException 空值、未知前缀或非十进制（1002）
     */
    static long parseId(String subjectNo) {
        return BusinessNo.parse(subjectNo);
    }

    /**
     * 库内 {@code subject_id} → 对外主体号。
     *
     * @param type      主体类型（未知类型按裸十进制输出，不臆造前缀）
     * @param subjectId 库内主体编号
     */
    static String format(SubjectType type, long subjectId) {
        if (type == SubjectType.MERCHANT) {
            return BusinessNo.MERCHANT.format(subjectId);
        }
        if (type == SubjectType.PERSON) {
            return BusinessNo.PERSON.format(subjectId);
        }
        return Long.toString(subjectId);
    }

    /**
     * 榜单刷新用的主体唯一键（与 {@code uk(subject_type, subject_id)} 同构，只用于集合比较）。
     */
    static String key(String subjectType, long subjectId) {
        return subjectType + "#" + subjectId;
    }
}