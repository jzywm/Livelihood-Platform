package com.msz.cred.domain.service;

/**
 * L1/L2 字段脱敏策略（R-03：档案脱敏公示、不泄露 L1/L2，design D5）。
 *
 * <p><b>样例逐字对齐 {@code services/cred/docs/er.md} §3 R-03 条</b>：{@code 张*}（法定代表人/两字姓名）、
 * {@code 李*华}（三字姓名）、{@code 91130100**********}（统一社会信用代码）。</p>
 *
 * <p><b>规则（本类唯一出处）</b>：</p>
 * <ul>
 *   <li><b>姓名</b>：1 字 → {@code *}（全遮，保留首字即等于泄露）；2 字 → 首字 + {@code *}；≥3 字 →
 *       保留首尾、中间逐字打星（{@code 李*华}；四字名 {@code 欧**娜}）。适用于
 *       {@code merchant.legal_person} 与 {@code person.name}。</li>
 *   <li><b>证件号</b>：保留前 8 位、其余逐字打星（{@code 91130100**********}）；长度 ≤8 位时全遮
 *       （不足 8 位再保留前缀会暴露过多）。适用于 {@code merchant.license_no}（L2）与
 *       {@code person.id_no}（L1）。</li>
 *   <li><b>空值</b>：{@code null} → {@code null}（无值不造空串）；空串 → 空串。</li>
 * </ul>
 *
 * <p>纯函数、无状态、无 IO、无框架依赖（G-06 域层边界）；本类只做输出脱敏，不承担加密与解密。</p>
 */
public final class MaskingPolicy {

    /** 证件号保留前缀位数（统一社会信用代码 18 位 → 保留 {@code 91130100} 8 位）。 */
    public static final int CREDENTIAL_VISIBLE_PREFIX = 8;

    private MaskingPolicy() {
    }

    /**
     * 姓名脱敏：{@code 张三 → 张*}、{@code 李伟华 → 李*华}。
     *
     * @param name 姓名（可空）
     * @return 脱敏后的姓名；{@code null} 入参返回 {@code null}，空串返回空串
     */
    public static String maskName(String name) {
        if (name == null) {
            return null;
        }
        if (name.isEmpty()) {
            return "";
        }
        if (name.length() == 1) {
            return "*";
        }
        if (name.length() == 2) {
            return name.charAt(0) + "*";
        }
        return name.charAt(0) + "*".repeat(name.length() - 2) + name.charAt(name.length() - 1);
    }

    /**
     * 证件号脱敏：{@code 91130100ABCDEFGHIJ → 91130100**********}（前 8 位保留，其余逐字打星）。
     *
     * <p>统一社会信用代码（{@code merchant.license_no}）与身份证号（{@code person.id_no}）同一规则；
     * 调用方不得各自拼脱敏串（口径唯一出处在本方法）。</p>
     *
     * @param credentialNo 证件号（可空）
     * @return 脱敏后的证件号；{@code null} 入参返回 {@code null}，空串返回空串
     */
    public static String maskCredentialNo(String credentialNo) {
        if (credentialNo == null) {
            return null;
        }
        int length = credentialNo.length();
        if (length <= CREDENTIAL_VISIBLE_PREFIX) {
            return "*".repeat(length);
        }
        return credentialNo.substring(0, CREDENTIAL_VISIBLE_PREFIX) + "*".repeat(length - CREDENTIAL_VISIBLE_PREFIX);
    }
}