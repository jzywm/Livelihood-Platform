package com.msz.acc.pojo.vo;

/**
 * 小程序会话凭据视图（openapi `ClientSessionView`，design D2）。
 *
 * <p>与 {@link SessionView} 的唯一差别是多带 {@code refreshToken} / {@code refreshExpiresIn}：
 * 小程序没有浏览器 Cookie 语义，刷新令牌只能经**响应体**下发。这是「刷新令牌不出现在响应体」
 * 这条红线**唯一**的具名例外，且仅限
 * {@code POST /acc/auth/miniprogram/{login,refresh}} 两个端点。</p>
 *
 * <p><b>日志脱敏</b>：本视图的 {@code refreshToken} 是凭据原文，MUST NOT 写入任何日志；
 * 序列化后只可返回给发起请求的小程序客户端。</p>
 *
 * @param accessToken      短 token（HS256 JWT，≤15 分钟）
 * @param tokenType        固定 {@code Bearer}，与 {@link SessionView#BEARER} 同口径
 * @param expiresIn        短 token 有效期（秒），与 Web 端一致
 * @param accountId        账户 ID（{@code acc_<account_id>}）
 * @param role             六方角色
 * @param mfa              是否已完成 MFA
 * @param refreshToken     refresh 原文（仅小程序端点返回；客户端每次轮换后必须覆盖旧值）
 * @param refreshExpiresIn refresh 有效期（秒），与 Web 端 Cookie 的 {@code Max-Age} 同源
 */
public record ClientSessionView(String accessToken, String tokenType, long expiresIn, String accountId,
                                String role, boolean mfa, String refreshToken, long refreshExpiresIn) {

    /**
     * 由 {@link SessionView} 补齐小程序独有字段。
     *
     * <p>刻意复用 {@link SessionView} 的装配结果（短 token 字段口径只有一处），避免两条路径
     * 对 {@code expiresIn} / {@code accountId} 各算一套。</p>
     */
    public static ClientSessionView of(SessionView view, String refreshToken, long refreshExpiresIn) {
        return new ClientSessionView(view.accessToken(), view.tokenType(), view.expiresIn(), view.accountId(),
                view.role(), view.mfa(), refreshToken, refreshExpiresIn);
    }
}