package com.msz.cred.domain.support;

import com.msz.common.api.ErrorCode;

/**
 * CRED 业务号前缀（{@code services/cred/docs/er.md} §5.4「分布式 ID 与主键策略」+ §6 各表主键注释，
 * design D4「主键走雪花 ID，业务号在边界解析/格式化」）。
 *
 * <p><b>口径</b>：库内主键是 {@code bigint} 雪花 ID；API 输出「前缀 + 十进制」字符串（{@code m_} 商户 /
 * {@code p_} 人员），防 JS 大数精度丢失（er.md §3 第 168 行、§5.4 第 230~231 行）。本枚举是前缀的
 * 唯一定义处，只做 {@code long <-> String} 的纯转换：不查库、不发号、不生成 ID。</p>
 *
 * <p><b>入参解析</b>（design D4）：纯数字与带前缀都接受（{@code m_20260825001} 的数字段是<b>示例值</b>，
 * 不是雪花值，故不做长度校验，也不校验前导零）；前缀不匹配或格式非法 → 1002 {@code PARAM_FORMAT}。
 * 前缀只用于路由解析，<b>不作为主体类型判定依据</b>（{@code credit_score.subject_type} 才是权威）。</p>
 *
 * <p>纯 Java、无框架依赖（G-06）。</p>
 */
public enum BusinessNo {

    /** 商户号（{@code merchant.merchant_id}，er.md §6.1 第 277 行）。 */
    MERCHANT("m_", "merchant.merchant_id"),
    /** 人员档案号（{@code person.person_id}，er.md §6.5 第 339 行）。 */
    PERSON("p_", "person.person_id");

    private final String prefix;
    private final String sourceColumn;

    BusinessNo(String prefix, String sourceColumn) {
        this.prefix = prefix;
        this.sourceColumn = sourceColumn;
    }

    /** 前缀字面量（含下划线，如 {@code m_}）；全模块唯一出处。 */
    public String prefix() {
        return prefix;
    }

    /** 该前缀对应的库内列（er.md §6 数据字典口径），仅用于溯源与断言，不参与格式化。 */
    public String sourceColumn() {
        return sourceColumn;
    }

    /**
     * 库内 long → 对外业务号字符串。
     *
     * @param id 库内主键值，须非负（负数属调用方编程错误，抛 {@link IllegalArgumentException}）
     */
    public String format(long id) {
        if (id < 0) {
            throw new IllegalArgumentException("业务号不得为负数: " + id);
        }
        return prefix + id;
    }

    /**
     * 对外业务号 → 库内 long：接受已知前缀（{@code m_}/{@code p_}）或纯十进制数字。
     *
     * @param raw 业务号（可带首尾空白；可空）
     * @return 剥前缀后的 long 值
     * @throws CredBusinessException 空值、未知前缀形态或非十进制数值（1002）
     */
    public static long parse(String raw) {
        String trimmed = requireText(raw);
        for (BusinessNo kind : values()) {
            if (trimmed.startsWith(kind.prefix)) {
                return parseDigits(trimmed.substring(kind.prefix.length()), raw);
            }
        }
        return parseDigits(trimmed, raw);
    }

    /**
     * 按期望类型解析业务号（design D4「前缀不匹配 → 1002」）：纯数字在任何期望类型下都接受
     * （历史/内部调用可能有裸 ID），显式前缀必须与期望一致。
     *
     * @param expected 期望的业务号类型（不得为 null）
     * @param raw      业务号（可带首尾空白；可空）
     * @return 剥前缀后的 long 值
     * @throws CredBusinessException 前缀与期望不匹配或数值非法（1002）
     */
    public static long parseAs(BusinessNo expected, String raw) {
        if (expected == null) {
            throw new IllegalArgumentException("expected 不得为 null");
        }
        String trimmed = requireText(raw);
        for (BusinessNo kind : values()) {
            if (trimmed.startsWith(kind.prefix)) {
                if (kind != expected) {
                    throw invalid(raw, "业务号前缀不匹配（期望 " + expected.prefix + "）");
                }
                return parseDigits(trimmed.substring(kind.prefix.length()), raw);
            }
        }
        return parseDigits(trimmed, raw);
    }

    private static String requireText(String raw) {
        if (raw == null || raw.isBlank()) {
            throw invalid(raw, "业务号为空");
        }
        return raw.trim();
    }

    private static long parseDigits(String digits, String raw) {
        if (digits.isEmpty()) {
            throw invalid(raw, "业务号缺少数值部分");
        }
        for (int i = 0; i < digits.length(); i++) {
            char c = digits.charAt(i);
            if (c < '0' || c > '9') {
                throw invalid(raw, "业务号数值不是十进制数字");
            }
        }
        try {
            return Long.parseLong(digits);
        } catch (NumberFormatException e) {
            throw invalid(raw, "业务号数值超出 long 范围");
        }
    }

    private static CredBusinessException invalid(String raw, String reason) {
        return new CredBusinessException(ErrorCode.PARAM_FORMAT, reason + "：" + raw);
    }
}