package com.msz.prod.application.support;

/**
 * 「本域供应商号 → CRED 主体号」的解析三态（design D3 / D5，spec「信用主体号在单一解析点确定」）。
 *
 * <p><b>为什么需要三态而不是「有/无」</b>：两种「查不到」的成因不同、责任方也不同，混成一个
 * 布尔值会让日志与台账再次跑偏（P-62 已因「误归 P-50」付过一次学费）：</p>
 * <ul>
 *   <li>{@link #RESOLVED}：拿到了 CRED 认可的主体号，正常取分；</li>
 *   <li>{@link #UNRESOLVED}：<b>本域</b>没有权威映射（例如 {@code "m_" + accountId} 这种推断拼接
 *       已被 P-66 取证判为「不等价」），责任在我方，需带供应商号打 WARN；</li>
 *   <li>{@link #NO_RECORD}：<b>CRED</b> 明确回该主体无信用分记录（{@code 404} / {@code 3006}），
 *       责任在对方数据，属正常业务态。</li>
 * </ul>
 *
 * <p><b>对上的暴露面只有「有分 / 无分」</b>：{@link #UNRESOLVED} 与 {@link #NO_RECORD} 统一降级为
 * {@code creditScore = 0} + {@code trusted = false}（见 {@link CreditScores}），不写 {@code null}、
 * 不伪造分数；三态的区分只用于日志与后续 P-66 定档，不外泄到响应。</p>
 */
public enum CredSubjectResolution {

    /** 已解析出 CRED 认可的主体号。 */
    RESOLVED,

    /** 本域无权威映射（fail-closed：不猜、不截取、不加前缀）。 */
    UNRESOLVED,

    /** CRED 明确无该主体的信用分记录。 */
    NO_RECORD;

    /** 是否为「无信用分」降级态（{@link #UNRESOLVED} 与 {@link #NO_RECORD} 都是）。 */
    public boolean isMissing() {
        return this != RESOLVED;
    }
}
