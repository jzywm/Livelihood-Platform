package com.msz.acc.config;

import com.msz.acc.infrastructure.captcha.CaptchaTestModeGuard;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * ACC 服务配置（前缀 {@code acc.*}）。
 *
 * <ul>
 *   <li>{@code acc.internal-token}：内部接口鉴权 token（默认测试值，测试环境可改）。</li>
 *   <li>{@code acc.callback-secret}：实名回调验签密钥（HMAC-SHA256，默认测试值）。</li>
 *   <li>{@code acc.realname.authorize-url-template}：实名授权跳转模板，占位符 {@code {bizId}}。</li>
 *   <li>{@code acc.jwt-secret}：JWT HS256 签名密钥（默认测试值）；**同时用于短 token 与 refresh**。</li>
 *   <li>{@code acc.channel.*-base-url}：实名/支付/账单通道基址（M1 默认本地占位，测试经 WireMock 注入）。</li>
 *   <li>{@code acc.redis.*}：会话存储 Redis 连接（R-A6）——{@code acc.session.store=redis} 时**必填**
 *       （缺 {@code host} 即启动失败，见 {@code AccConfiguration#sessionStore}）；反之，
 *       **已配置 {@code host} 却不取 {@code redis}**（含默认 {@code memory}）同样启动失败（C1/R-A11），
 *       避免「配了 Redis 却仍走进程内」的静默降级；进程内实现**仅单元测试/演练兜底，不可用于生产**
 *       （无法与网关共享吊销名单 ⇒ 登出/踢人失效）。</li>
 *   <li>{@code acc.session.*}：会话凭据配置（R-A7 + L1/R-A8 + C1/R-A11，与 PDD v1.18 §8.4.1 口径一致）：
 *       {@code store}（{@code memory}|{@code redis}，默认 {@code memory}；**生产必须设 redis**）——
 *       合法组合只有「{@code redis} + 非空 host」与「{@code memory} + 空 host」。</li>
 *   <li>{@code acc.captcha.test-mode}：人机验证测试模式（spec `acc-session`「人机验证测试可见性的受控开关」，
 *       默认 {@code false}）——**压测/联调专用**，开启后可按挑战读取正确答案；生产环境标识
 *       （Spring profile 以 {@code prod} 开头，即 {@code prod*}）下开启即启动失败，
 *       见 {@link CaptchaTestModeGuard}。</li>
 * </ul>
 */
@ConfigurationProperties(prefix = "acc")
public class AccProperties {

    private String internalToken = "acc-internal-test-token";
    private String callbackSecret = "acc-callback-test-secret";
    private String jwtSecret = "acc-jwt-test-secret-0123456789abcdef";
    /**
     * 真实数据源（变更 enable-acc-real-datasource）：
     * 为空时沿用 M1 的占位数据源（任何 DB 调用明确失败）；非空时建连接池并由 Flyway 建表。
     */
    private String dbUrl = "";
    /** 真实数据源账号；仅在 {@link #dbUrl} 非空时使用。 */
    private String dbUser = "";
    /** 真实数据源口令；仅在 {@link #dbUrl} 非空时使用。 */
    private String dbPassword = "";
    private String realnameAuthorizeUrlTemplate =
            "https://open.weixin.qq.com/connect/oauth2/authorize?bizId={bizId}";
    private final Channel channel = new Channel();
    private final Redis redis = new Redis();
    private final Session session = new Session();
    private final Captcha captcha = new Captcha();
    private final DemoLogin demoLogin = new DemoLogin();

    public String getInternalToken() {
        return internalToken;
    }

    public void setInternalToken(String internalToken) {
        this.internalToken = internalToken;
    }

    public String getCallbackSecret() {
        return callbackSecret;
    }

    public void setCallbackSecret(String callbackSecret) {
        this.callbackSecret = callbackSecret;
    }

    public String getJwtSecret() {
        return jwtSecret;
    }

    public String getDbUrl() {
        return dbUrl;
    }

    public void setDbUrl(String dbUrl) {
        this.dbUrl = dbUrl;
    }

    public String getDbUser() {
        return dbUser;
    }

    public void setDbUser(String dbUser) {
        this.dbUser = dbUser;
    }

    public String getDbPassword() {
        return dbPassword;
    }

    public void setDbPassword(String dbPassword) {
        this.dbPassword = dbPassword;
    }

    public void setJwtSecret(String jwtSecret) {
        this.jwtSecret = jwtSecret;
    }

    public String getRealnameAuthorizeUrlTemplate() {
        return realnameAuthorizeUrlTemplate;
    }

    public void setRealnameAuthorizeUrlTemplate(String realnameAuthorizeUrlTemplate) {
        this.realnameAuthorizeUrlTemplate = realnameAuthorizeUrlTemplate;
    }

    public Channel getChannel() {
        return channel;
    }

    public Redis getRedis() {
        return redis;
    }

    public Session getSession() {
        return session;
    }

    public Captcha getCaptcha() {
        return captcha;
    }

    public DemoLogin getDemoLogin() {
        return demoLogin;
    }

    /**
     * 会话存储 Redis 连接（{@code acc.redis.*}）。
     *
     * <p>{@code host} 默认空串 = **未配置**。{@code acc.session.store=redis} 时必填（缺失即启动失败）；
     * 反过来，{@code host} 已配置而 {@code acc.session.store} 仍为 {@code memory}（含默认值）同样启动失败
     * （C1/R-A11：避免「配了 Redis 却仍走进程内」导致登出/踢人静默失效）。
     * 生产部署必须指向网关读取 `revoked:jti:*` 的**同一个实例**。</p>
     */
    public static class Redis {

        private String host = "";
        private int port = 6379;
        private String username = "";
        private String password = "";

        public String getHost() {
            return host;
        }

        public void setHost(String host) {
            this.host = host;
        }

        public int getPort() {
            return port;
        }

        public void setPort(int port) {
            this.port = port;
        }

        public String getUsername() {
            return username;
        }

        public void setUsername(String username) {
            this.username = username;
        }

        public String getPassword() {
            return password;
        }

        public void setPassword(String password) {
            this.password = password;
        }
    }

    /**
     * 会话凭据配置（{@code acc.session.*}，R-A7）。
     *
     * <p>默认值与 PDD v1.18 §8.4.1 / 高并发 v0.9 §7.3 定档口径一致：短 token 15 分钟
     * （**不得超网关上限** {@code gateway.auth.access-token-max-ttl}=15m）、refresh 7 天、
     * 轮换宽限 5 秒、Cookie `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/acc/auth`。</p>
     */
    public static class Session {

        /**
         * 会话存储实现：{@code memory}（默认，仅测试/演练；此时 {@code acc.redis.host} 必须为空）
         * | {@code redis}（生产，必须配 acc.redis.host）。两个方向的错配均启动失败（R-A8 + C1/R-A11）。
         */
        private String store = "memory";

        /**
         * 短 token 有效期（秒）。默认 900 = 15 分钟；**可配且真正生效**，但夹紧到
         * {@code [60, 900]}（FIX-1/B6：上限 = 网关策略上限，越界启动 WARN 并按边界签发）。
         */
        private long accessTokenTtlSeconds = 900L;

        /** 长 token（refresh）有效期（秒）。默认 604800 = 7 天。 */
        private long refreshTokenTtlSeconds = 604_800L;

        /** 轮换并发宽限窗口（秒）：窗口内重复换发按并发重试处理，不判泄露。 */
        private long rotationGraceSeconds = 5L;

        /**
         * 换发/仅凭 Cookie 登出允许的**跨源**来源（逗号分隔，如 {@code https://app.example.com}）。
         *
         * <p>默认空 = **只放行同源**（裁定 R-A15：{@code Origin} 与请求自身 scheme+host[:port] 一致即
         * 直接放行，无需配置）；只有**前端与 API 跨源部署**时才需要在此列出前端入口来源。
         * 带来源头、跨源且不在列表 → 401 + 2001（且不轮换任何 token）。</p>
         */
        private String allowedOrigins = "";

        /** refresh Cookie 名。 */
        private String cookieName = "refresh_token";

        /** refresh Cookie 是否带 Secure（生产必须 true；本地 HTTP 演练可置 false）。 */
        private boolean cookieSecure = true;

        /** refresh Cookie SameSite 取值（Lax/Strict/None；None 需配合 Secure）。 */
        private String cookieSameSite = "Lax";

        public String getStore() {
            return store;
        }

        public void setStore(String store) {
            this.store = store;
        }

        public long getAccessTokenTtlSeconds() {
            return accessTokenTtlSeconds;
        }

        public void setAccessTokenTtlSeconds(long accessTokenTtlSeconds) {
            this.accessTokenTtlSeconds = accessTokenTtlSeconds;
        }

        public long getRefreshTokenTtlSeconds() {
            return refreshTokenTtlSeconds;
        }

        public void setRefreshTokenTtlSeconds(long refreshTokenTtlSeconds) {
            this.refreshTokenTtlSeconds = refreshTokenTtlSeconds;
        }

        public long getRotationGraceSeconds() {
            return rotationGraceSeconds;
        }

        public void setRotationGraceSeconds(long rotationGraceSeconds) {
            this.rotationGraceSeconds = rotationGraceSeconds;
        }

        public String getAllowedOrigins() {
            return allowedOrigins;
        }

        public void setAllowedOrigins(String allowedOrigins) {
            this.allowedOrigins = allowedOrigins;
        }

        public String getCookieName() {
            return cookieName;
        }

        public void setCookieName(String cookieName) {
            this.cookieName = cookieName;
        }

        public boolean isCookieSecure() {
            return cookieSecure;
        }

        public void setCookieSecure(boolean cookieSecure) {
            this.cookieSecure = cookieSecure;
        }

        public String getCookieSameSite() {
            return cookieSameSite;
        }

        public void setCookieSameSite(String cookieSameSite) {
            this.cookieSameSite = cookieSameSite;
        }
    }

    /**
     * 人机验证配置（{@code acc.captcha.*}，spec `acc-session`「人机验证测试可见性的受控开关」）。
     *
     * <p>{@code test-mode} 默认 {@code false}：关闭时「按挑战读取答案」的入口表现为不存在（404），
     * 验证链路与票据一次性语义完全不受影响。仅压测/联调可显式开启；生产环境标识
     * （Spring profile 以 {@code prod} 开头，即 {@code prod*}）下开启即启动失败
     * （{@link CaptchaTestModeGuard}），非生产开启则启动输出一条 WARN。</p>
     */
    public static class Captcha {

        /** 测试模式开关：默认关；开启后仅测试可见性能力生效，校验链路不旁路。 */
        private boolean testMode = false;

        public boolean isTestMode() {
            return testMode;
        }

        public void setTestMode(boolean testMode) {
            this.testMode = testMode;
        }
    }


    /**
     * 演示登录配置（PRD 34 R1，{@code acc.demo-login.*}）。
     *
     * <p><b>默认关闭</b>：{@code enabled} 缺省 {@code false}，关闭时 {@code POST /acc/auth/demo-login}
     * 表现为入口不存在（404，不泄露实现信息）。开启时必须同时显式配置固定口令
     * （{@code code}，只从环境变量注入，不写进源码/文档）与可登录的演示号码白名单
     * （{@code mobiles}，逗号分隔）；生产环境标识下开启即启动失败（{@code DemoLoginGuard}）。</p>
     *
     * <p>演示口令不落明文日志，每次成功登录写 {@code acc.session.audit} 审计（账号/时间/来源）。</p>
     */
    public static class DemoLogin {

        /** 开关：默认 false。 */
        private boolean enabled = false;

        /** 演示用固定口令；无源码缺省值，必须由 {@code DEMO_LOGIN_CODE} 注入。 */
        private String code = "";

        /** 允许演示登录的号码白名单（逗号分隔）；无源码缺省值，必须由 {@code DEMO_LOGIN_MOBILES} 注入。 */
        private String mobiles = "";

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public String getCode() {
            return code;
        }

        public void setCode(String code) {
            this.code = code;
        }

        public String getMobiles() {
            return mobiles;
        }

        public void setMobiles(String mobiles) {
            this.mobiles = mobiles;
        }

        /** 解析后的允许号码集合（去空白、忽略空项、去重）。 */
        public java.util.Set<String> allowedMobiles() {
            if (mobiles == null || mobiles.isBlank()) {
                return java.util.Set.of();
            }
            java.util.Set<String> allowed = new java.util.LinkedHashSet<>();
            for (String part : mobiles.split(",")) {
                String trimmed = part.trim();
                if (!trimmed.isEmpty()) {
                    allowed.add(trimmed);
                }
            }
            return java.util.Collections.unmodifiableSet(allowed);
        }
    }

    /** 第三方通道基址（{@code acc.channel.*}）。 */
    public static class Channel {

        private String realnameBaseUrl = "http://localhost:9999";
        private String paymentBaseUrl = "http://localhost:9998";
        private String statementBaseUrl = "http://localhost:9997";

        public String getRealnameBaseUrl() {
            return realnameBaseUrl;
        }

        public void setRealnameBaseUrl(String realnameBaseUrl) {
            this.realnameBaseUrl = realnameBaseUrl;
        }

        public String getPaymentBaseUrl() {
            return paymentBaseUrl;
        }

        public void setPaymentBaseUrl(String paymentBaseUrl) {
            this.paymentBaseUrl = paymentBaseUrl;
        }

        public String getStatementBaseUrl() {
            return statementBaseUrl;
        }

        public void setStatementBaseUrl(String statementBaseUrl) {
            this.statementBaseUrl = statementBaseUrl;
        }
    }
}
