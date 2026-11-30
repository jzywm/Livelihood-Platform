package com.msz.trade.application.order;

/**
 * 调用者身份上下文（design D12 / Ruling 7）：由 {@code infrastructure/auth/TrustedHeaderAuthFilter}
 * 从网关受信头 {@code X-User-Id} / {@code X-User-Role} / {@code X-User-Mfa} 解析后写入请求属性；
 * controller 读属性（缺失时按同口径从请求头兜底解析），application 只吃本 record，不碰 Web 类型。
 *
 * <p><b>为什么放在 application/order</b>：本组写域不含 {@code application/port/}（只允许既有接口加方法），
 * 而 {@code infrastructure} 可以 import {@code application}、{@code controller} 不能 import
 * {@code infrastructure}（07 号 G-04）——请求属性键与值类型放这里，是三层都能同时引用、
 * 又不违反依赖方向的唯一位置。</p>
 *
 * <p><b>{@code userId} 缺失即 fail-closed</b>：解析失败由调用方抛 {@code 401 + 2001}（Ruling 7），
 * 绝不退化成匿名放行；监管角色（{@code REGULATOR}）只读，<b>不</b>进入任何写操作放行名单
 * （spec「买卖双方权限边界」）。</p>
 *
 * @param userId 账号号（网关注入，非负十进制）
 * @param role   六方角色词（可空：写操作只按「本人」判定，不按角色放行）
 * @param mfa    {@code X-User-Mfa == "true"} 的判定结果（本组只承载，验收 MFA 属 4.1）
 */
public record OrderActor(long userId, String role, boolean mfa) {

    /** 请求属性名：过滤器写入、controller 读取（同一字符串是两侧唯一契约）。 */
    public static final String REQUEST_ATTRIBUTE = "trade.orderActor";

    /** 契约要求的 MFA 头取值（Ruling 2：必须逐字 {@code "true"}，不接受大小写变体）。 */
    public static final String MFA_HEADER_VALUE = "true";

    /**
     * 验收类敏感操作的 MFA 判定（Ruling 2）：{@code X-User-Mfa} 必须<b>逐字</b>等于
     * {@code "true"}；{@code "TRUE"} / {@code "1"} / 缺失一律不通过。
     *
     * @param rawHeader 原始 {@code X-User-Mfa} 请求头（可空）
     * @return {@code true} = 已通过
     */
    public static boolean mfaGranted(String rawHeader) {
        return MFA_HEADER_VALUE.equals(rawHeader);
    }
}