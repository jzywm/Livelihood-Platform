package com.msz.acc.controller;

import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.SessionOperations;
import com.msz.acc.pojo.vo.ClientSessionView;
import com.msz.acc.pojo.vo.SessionView;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.OriginValidator;
import com.msz.acc.infrastructure.auth.session.AccessTokenIssuer;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.common.api.Envelope;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.util.Map;
import com.msz.acc.controller.support.SessionViewAssembler;

/**
 * 会话凭据端点（openapi v1.2.0 `/acc/auth/{login,refresh,logout}` + 小程序
 * `/acc/auth/miniprogram/{login,refresh}`；spec `acc-session`）。
 *
 * <ul>
 *   <li>{@code POST /acc/auth/login}：手机号 + 人机验证票据免密登录；短 token 走响应体，
 *       长 token **仅** `Set-Cookie`（HttpOnly/Secure/SameSite/Path 见 {@link SessionCookie}）。</li>
 *   <li>{@code POST /acc/auth/refresh}：以 Cookie 中的长 token 换发新 token 对；先做
 *       Origin/Referer 校验（R-A3），**校验不过则不轮换任何 token**。</li>
 *   <li>{@code POST /acc/auth/miniprogram/login}：小程序登录——复用同一个 {@link SessionFlow#login}
 *       用例，刷新令牌与有效期经**响应体**（{@link ClientSessionView}）下发，**不写也不读 Cookie**。</li>
 *   <li>{@code POST /acc/auth/miniprogram/refresh}：小程序换发——刷新令牌经**请求体**传入，复用同一个
 *       {@link SessionFlow#refresh} 用例（单次使用/轮换/重用检测/宽限窗口不变），响应体返回新令牌对，
 *       不做来源头校验（小程序无浏览器 Cookie 语义，spec「小程序端点不下发也不读取会话 Cookie」）。</li>
 *   <li>{@code POST /acc/auth/logout}：吊销当前会话族（短 token 的 `jti` 入网关共享吊销名单 +
 *       族失效 + 清 Cookie）；同时接受「有效短 token」或「仅凭长 token Cookie」两种凭据，
 *       后者同样校验来源；**幂等**。</li>
 * </ul>
 *
 * <p><b>日志脱敏</b>：本类不打日志，token 原文与 Cookie 值只出现在响应体/响应头中，不进任何日志
 * 语句（审计事件由 {@link SessionFlow} 以族/jti/账户维度记录，不含 token 原文；小程序端点收到的
 * 请求体令牌同样不落日志）。</p>
 *
 * <p><b>短 token 解析（登出）</b>：网关已验签并把身份放进 `X-User-*` 头，但登出需要**精确的 jti 与
 * 会话族**（还要算剩余有效期写吊销名单 TTL），故本控制器用同一个 {@link JwtCodec} 与**同一个
 * {@link Clock}**（与签发侧同源——用系统时钟另行判定会在时钟不可注入时把刚签发的合法 token
 * 误判为已过期）解析；解析失败一律按「无短 token」处置，交由 Cookie 兜底（不因头部异常直接 500）。</p>
 */
@RestController
public class AuthController {

    private static final String BEARER_PREFIX = "Bearer ";

    /** openapi LoginRequest。refresh 无请求体。 */
    public record LoginRequest(String mobile, String captchaToken) {
    }

    /** openapi RefreshBody：小程序换发端点经请求体承载的刷新令牌（Web 端仍只认 Cookie）。 */
    public record RefreshBody(String refreshToken) {
    }

    /** openapi LogoutResult。 */
    public record LogoutResult(boolean revoked) {
    }

    private final SessionOperations sessionFlow;
    private final OriginValidator originValidator;
    private final SessionCookie sessionCookie;
    private final SessionViewAssembler viewMapper;
    private final JwtCodec jwtCodec;
    private final String jwtSecret;
    private final Clock clock;

    public AuthController(SessionOperations sessionFlow, OriginValidator originValidator,
                          SessionCookie sessionCookie, SessionViewAssembler viewMapper, JwtCodec jwtCodec,
                          String jwtSecret, Clock clock) {
        this.sessionFlow = sessionFlow;
        this.originValidator = originValidator;
        this.sessionCookie = sessionCookie;
        this.viewMapper = viewMapper;
        this.jwtCodec = jwtCodec;
        this.jwtSecret = jwtSecret;
        this.clock = clock;
    }

    /**
     * 免密登录：签发双 token（长 token 仅 Set-Cookie）。
     *
     * <p>请求体按契约 {@code requestBody.required: true} 声明为必填：缺体/不可解析由全局异常处理器
     * 统一映射为 400 + 1002（契约 400 公共响应，code=1xxx），不再当作登录因子失败回 401。</p>
     */
    @PostMapping("/acc/auth/login")
    public Envelope<SessionView> login(@RequestBody LoginRequest body,
                                       HttpServletRequest request, HttpServletResponse response) {
        SessionFlow.LoginOutcome outcome = sessionFlow.login(body.mobile(), body.captchaToken());
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie.setCookieValue(outcome.refreshToken()));
        return Envelope.ok(viewMapper.toView(outcome), TraceIds.of(request));
    }

    /** 换发：refresh 单次使用 + 轮换；来源校验不过则拒绝且不轮换。 */
    @PostMapping("/acc/auth/refresh")
    public Envelope<SessionView> refresh(HttpServletRequest request, HttpServletResponse response) {
        requireTrustedOrigin(request);
        String refreshToken = sessionCookie.refreshTokenOf(request);
        if (refreshToken == null) {
            throw new AuthException("缺少 refresh Cookie");
        }
        SessionFlow.RefreshOutcome outcome = sessionFlow.refresh(refreshToken);
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie.setCookieValue(outcome.refreshToken()));
        return Envelope.ok(viewMapper.toView(outcome), TraceIds.of(request));
    }

    /**
     * 小程序登录：复用 {@link SessionFlow#login}，刷新令牌经响应体下发。
     *
     * <p>刻意**不注入** {@link HttpServletResponse}：本端点 MUST NOT 写 `Set-Cookie`（spec「小程序端点
     * 不下发也不读取会话 Cookie」），不持有响应对象即从签名上排除误写可能。</p>
     */
    @PostMapping("/acc/auth/miniprogram/login")
    public Envelope<ClientSessionView> miniprogramLogin(@RequestBody LoginRequest body,
                                                        HttpServletRequest request) {
        SessionFlow.LoginOutcome outcome = sessionFlow.login(body.mobile(), body.captchaToken());
        return Envelope.ok(viewMapper.toClientView(outcome), TraceIds.of(request));
    }

    /**
     * 小程序换发：刷新令牌**只**从请求体读取，复用 {@link SessionFlow#refresh}。
     *
     * <p>不做 `Origin`/`Referer` 校验：该防护针对浏览器自动携带 Cookie 的 CSRF 载体，而小程序端点
     * 既不读 Cookie、也不写 Cookie（设计 D1/D3）。轮换、单次使用、重用检测与 5 秒宽限窗口仍全部由
     * 既有流程实现，本方法不复制任何判定逻辑。</p>
     *
     * <p>请求体缺 {@code refreshToken} 按「无有效刷新凭据」处置（401 + 2001），与 Web 端缺 Cookie
     * 同口径；请求体本身不可解析仍由全局异常处理器映射为 400 + 1002。</p>
     */
    @PostMapping("/acc/auth/miniprogram/refresh")
    public Envelope<ClientSessionView> miniprogramRefresh(@RequestBody RefreshBody body,
                                                          HttpServletRequest request) {
        if (body.refreshToken() == null || body.refreshToken().isBlank()) {
            throw new AuthException("缺少 refreshToken");
        }
        SessionFlow.RefreshOutcome outcome = sessionFlow.refresh(body.refreshToken());
        return Envelope.ok(viewMapper.toClientView(outcome), TraceIds.of(request));
    }

    /** 登出：吊销会话族 + 清 Cookie（幂等）。 */
    @PostMapping("/acc/auth/logout")
    public Envelope<LogoutResult> logout(HttpServletRequest request, HttpServletResponse response) {
        AccessClaims claims = accessClaimsOf(request);
        String refreshToken = sessionCookie.refreshTokenOf(request);
        if (claims == null) {
            // 仅凭长 token Cookie 登出：与换发同口径校验来源（R-A3）
            requireTrustedOrigin(request);
        }
        SessionFlow.LogoutOutcome outcome = sessionFlow.logout(claims == null ? null : claims.jti(),
                claims == null ? null : claims.familyId(), claims == null ? 0L : claims.remainingSeconds(),
                refreshToken);
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie.clearCookieValue());
        return Envelope.ok(new LogoutResult(outcome.revoked()), TraceIds.of(request));
    }

    /** 来源校验（R-A3 + R-A15）：带来源头、跨源且不在允许列表 → 401 + 2001（且调用方不做任何轮换）。 */
    private void requireTrustedOrigin(HttpServletRequest request) {
        if (!originValidator.isAllowed(request.getHeader("Origin"), request.getHeader("Referer"),
                requestOrigin(request))) {
            throw new AuthException("来源不在允许列表");
        }
    }

    /**
     * 请求自身来源（同源判据，R-A15）。
     *
     * <p>优先取入口/网关在转发时写入的 {@code X-Forwarded-Proto}/{@code X-Forwarded-Host}：
     * 浏览器看到的来源是**对外**来源，而请求抵达 ACC 时 Host 已被入口改写（Nginx → 网关 → ACC），
     * 只用 {@code request.getServerName()} 会把合法的同源请求误判为跨源（正是 I1 的症状）。</p>
     *
     * <p>为什么不担心伪造：CSRF 的载体是浏览器自动携带 Cookie 的**简单请求**，而简单请求不允许
     * 携带自定义头（带自定义头会触发预检，服务端不返回 CORS 许可即被浏览器拦下）——攻击者无法
     * 用受害者的 Cookie 伪造出「Origin + X-Forwarded-Host 同源」的请求。</p>
     */
    private static String requestOrigin(HttpServletRequest request) {
        String scheme = firstHeaderValue(request.getHeader("X-Forwarded-Proto"));
        String forwardedHost = firstHeaderValue(request.getHeader("X-Forwarded-Host"));
        if (scheme == null && forwardedHost == null) {
            // 无转发头（直连/本地联调）：用请求本身的 scheme/host/port
            String host = request.getServerName();
            return host == null || host.isBlank() ? null
                    : request.getScheme() + "://" + host + ":" + request.getServerPort();
        }
        if (scheme == null) {
            scheme = request.getScheme();
        }
        String host = forwardedHost == null ? request.getServerName() : forwardedHost;
        int port = -1;
        if (host != null) {
            int colon = host.lastIndexOf(':');
            if (colon > 0 && host.indexOf(']') < colon) {
                port = parsePort(host.substring(colon + 1));
                host = host.substring(0, colon);
            }
        }
        if (host == null || host.isBlank()) {
            return null;
        }
        if (port < 0) {
            // 转发头未给端口 = 对外来源用的是该 scheme 的默认端口（**不能**回退到容器内部端口）
            String forwardedPort = firstHeaderValue(request.getHeader("X-Forwarded-Port"));
            port = forwardedPort == null ? -1 : parsePort(forwardedPort);
        }
        return scheme + "://" + host + (port > 0 ? ":" + port : "");
    }

    /** 取逗号分隔头部的第一个非空段（多级代理会追加，取第一段 = 最外层入口写入的值）。 */
    private static String firstHeaderValue(String header) {
        if (header == null || header.isBlank()) {
            return null;
        }
        String first = header.split(",")[0].trim();
        return first.isEmpty() ? null : first;
    }

    private static int parsePort(String value) {
        try {
            return Integer.parseInt(value.trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    /**
     * 解析短 token 的 jti / 会话族 / 剩余有效期；无有效短 token 返回 null。
     *
     * <p><b>FIX-1（M12）</b>：校验 {@code typ=access}——短 token 与 refresh 同算法同密钥，只验签会把
     * 放进 {@code Authorization: Bearer} 的 **refresh** 也解析出 {@code jti}/{@code fam}，登出便给一个
     * 非 access 的 jti 写 {@code revoked:jti:rf_*}（TTL 最长 7 天的冗余键）。非 access 一律按
     * 「无短 token」处置，交由 Cookie 兜底路径。</p>
     */
    private AccessClaims accessClaimsOf(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith(BEARER_PREFIX)) {
            return null;
        }
        String token = header.substring(BEARER_PREFIX.length()).trim();
        try {
            // 用与签发同一个 JwtCodec（含同一时钟）解析：过期判定的「现在」必须与签发侧同源，
            // 否则会因时钟不同步把刚签发的合法 token 误判为已过期
            Map<String, Object> claims = jwtCodec.verify(token, jwtSecret);
            if (!AccessTokenIssuer.TYPE_ACCESS.equals(claims.get("typ"))) {
                return null;
            }
            Object jti = claims.get("jti");
            Object family = claims.get("fam");
            Object exp = claims.get("exp");
            if (!(jti instanceof String jtiValue) || jtiValue.isBlank()
                    || !(family instanceof String familyValue) || familyValue.isBlank()
                    || !(exp instanceof Number expValue)) {
                return null;
            }
            return new AccessClaims(jtiValue, familyValue,
                    Math.max(expValue.longValue() - clock.instant().getEpochSecond(), 1L));
        } catch (RuntimeException e) {
            // 头部不可解析：按「无短 token」处置（Cookie 兜底），不因头部异常直接 500
            return null;
        }
    }

    /** 短 token 解析结果。 */
    private record AccessClaims(String jti, String familyId, long remainingSeconds) {
    }
}
