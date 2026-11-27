package com.msz.acc.controller.support;

import com.msz.acc.application.SessionFlow;
import com.msz.acc.pojo.vo.ClientSessionView;
import com.msz.acc.pojo.vo.SessionView;

/**
 * {@link SessionFlow} 结果 → 会话视图映射（登录与换发共用，口径一致）。
 *
 * <p>Web 端点只映射短 token：长 token 由控制器写 `Set-Cookie`，不进入响应体（spec「the refresh token
 * MUST be delivered only through Set-Cookie and MUST NOT appear in the response body」）。</p>
 *
 * <p>小程序端点（{@code /acc/auth/miniprogram/*}）因无浏览器 Cookie 语义，改用
 * {@link ClientSessionView} 在响应体携带 refresh 原文与有效期——这是上述红线**唯一**的具名例外
 * （spec「小程序端的刷新凭据传递」）。两条路径的短 token 字段仍由 {@link #toView} 统一装配。</p>
 *
 * <p><b>FIX-1/B6</b>：{@code expiresIn} 取**有效**短 token 有效期（装配层按
 * {@code acc.session.access-token-ttl-seconds} 夹紧后的值），不再硬编码 900——否则运维把有效期调小后
 * 客户端仍按 900s 使用已过期的短 token。</p>
 */
public final class SessionViewAssembler {

    /** refresh 默认有效期（秒）：与 {@code acc.session.refresh-token-ttl-seconds} 的默认值一致。 */
    private static final long DEFAULT_REFRESH_TOKEN_TTL_SECONDS = 604_800L;

    private final long accessTokenTtlSeconds;
    private final long refreshTokenTtlSeconds;

    public SessionViewAssembler(long accessTokenTtlSeconds) {
        this(accessTokenTtlSeconds, DEFAULT_REFRESH_TOKEN_TTL_SECONDS);
    }

    public SessionViewAssembler(long accessTokenTtlSeconds, long refreshTokenTtlSeconds) {
        this.accessTokenTtlSeconds = accessTokenTtlSeconds;
        this.refreshTokenTtlSeconds = refreshTokenTtlSeconds;
    }

    public SessionView toView(SessionFlow.LoginOutcome outcome) {
        return new SessionView(outcome.accessToken(), SessionView.BEARER,
                accessTokenTtlSeconds, accountIdOf(outcome.accountId()), outcome.role(),
                outcome.mfa());
    }

    public SessionView toView(SessionFlow.RefreshOutcome outcome) {
        return new SessionView(outcome.accessToken(), SessionView.BEARER,
                accessTokenTtlSeconds, accountIdOf(outcome.accountId()), outcome.role(),
                outcome.mfa());
    }

    /** 小程序登录视图：短 token 口径复用 {@link #toView}，另带 refresh 原文与有效期。 */
    public ClientSessionView toClientView(SessionFlow.LoginOutcome outcome) {
        return ClientSessionView.of(toView(outcome), outcome.refreshToken(), refreshTokenTtlSeconds);
    }

    /** 小程序换发视图：短 token 口径复用 {@link #toView}，另带轮换后的 refresh 与有效期。 */
    public ClientSessionView toClientView(SessionFlow.RefreshOutcome outcome) {
        return ClientSessionView.of(toView(outcome), outcome.refreshToken(), refreshTokenTtlSeconds);
    }

    /** 账户 ID 口径与 /acc/me 一致：{@code acc_<account_id>}。 */
    private static String accountIdOf(long accountId) {
        return "acc_" + accountId;
    }
}
