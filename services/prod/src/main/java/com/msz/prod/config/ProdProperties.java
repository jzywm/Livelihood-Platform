package com.msz.prod.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * PROD 配置载体（前缀 {@code prod}，design §6 / D6）：只做**绑定 + 启动期校验**，不含任何业务判断。
 *
 * <p>绑定的值：Redis / 幂等 / 存证（横切）与 CRED / AICORE / TRADE（出向端口，任务 5.2 / P-53）。
 * 月表拦截器参数归 {@code config/ShardingConfiguration}；出向端口的 Bean 装配归
 * {@code config/OutboundClientConfiguration}。所有敏感项由环境变量注入
 * （{@code PROD_REDIS_URI} / {@code PROD_CRED_INTERNAL_TOKEN} 等），仓库内不落真实口令。</p>
 *
 * <table border="1">
 *   <caption>本组绑定的配置项</caption>
 *   <tr><th>键</th><th>缺省</th><th>用途</th></tr>
 *   <tr><td>{@code prod.redis.uri}</td><td>{@code redis://localhost:6379/0}</td>
 *       <td>幂等槽位/结果键与存证链尾的 Redis 连接（装配 {@code LettuceStringRedisOps}）</td></tr>
 *   <tr><td>{@code prod.idempotency.ttl-seconds}</td><td>{@code 86400}（24h）</td>
 *       <td>上架幂等键保留时长（design D3 / D8）</td></tr>
 *   <tr><td>{@code prod.evidence.tail-ttl-seconds}</td><td>{@code 15552000}（180 天）</td>
 *       <td>存证链尾键 {@code prod:evidence:tail:{itemId}} 的 TTL，≥ 审计留痕 6 个月</td></tr>
 *   <tr><td>{@code prod.credit.base-url} / {@code .internal-token} / {@code .read-timeout-ms}</td>
 *       <td>{@code http://localhost:8085} / 空串 / {@code 2000}</td>
 *       <td>CRED 只读端口（C-10 / E-19 / E-20 / E-21）</td></tr>
 *   <tr><td>{@code prod.aicore.base-url} / {@code .internal-token} / {@code .read-timeout-ms}</td>
 *       <td>{@code http://localhost:8083} / 空串 / {@code 3000}</td>
 *       <td>AICORE 出向端口（C-11 / E-19 / E-20 / E-21）</td></tr>
 *   <tr><td>{@code prod.trade.base-url} / {@code .internal-token} / {@code .read-timeout-ms}</td>
 *       <td>{@code http://localhost:8087} / 空串 / {@code 800}</td>
 *       <td>TRADE 内部评价只读端口（P-53 / design D5）；Token 复用平台内部 Token
 *       {@code PROD_INTERNAL_TOKEN}（与 E-44 {@code TRADE_INTERNAL_TOKEN} 同值）；读超时须小于
 *       网关 PROD 路由的 1000ms，才能在被网关截断前完成空聚合降级</td></tr>
 *   <tr><td>{@code prod.internal-token}</td><td>空串（= fail-closed）</td>
 *       <td><b>进向</b>内部 Token：守卫 {@code /prod/internal/**}（本变更 8.1 的秒杀凭证核销，口径 C-18）；
 *       与上两行的出向 Token 分属两个方向，不复用变量</td></tr>
 * </table>
 *
 * <p><b>启动期校验</b>（{@link #afterPropertiesSet()}）：Redis URI 非空且必须是
 * {@code redis://} 或 {@code rediss://} 形态；两个 TTL 必须为正数；CRED / AICORE 的基址非空且必须是
 * {@code http://} / {@code https://} 形态、读超时必须为正数。任一不满足即启动失败（fail-fast），
 * 不允许「配置错了先跑起来再说」。</p>
 *
 * <p><b>内部 Token 缺省为空串</b>：E-20 只登记「形态」（{@code your_internal_token}），真实值由部署方
 * 注入；未配置时客户端<b>不发</b> {@code X-Internal-Token} 头（design D6，同 {@code services/profile}
 * 先例），本类只打 WARN、不 fail-fast。{@code PROD_DEP_STUB} 只作构建/启动层开关（E-18），
 * 服务代码不读它做实现选择，故<b>不绑定</b>到本类。</p>
 */
@ConfigurationProperties(prefix = "prod")
public class ProdProperties implements InitializingBean {

    private static final Logger log = LoggerFactory.getLogger(ProdProperties.class);

    private final RedisSettings redis = new RedisSettings();
    private final IdempotencySettings idempotency = new IdempotencySettings();
    private final EvidenceSettings evidence = new EvidenceSettings();
    private final CreditSettings credit = new CreditSettings();
    private final AiCoreSettings aicore = new AiCoreSettings();
    private final TradeSettings trade = new TradeSettings();

    /**
     * 进向内部 Token（{@code X-Internal-Token}，守卫 {@code /prod/internal/**}；本变更 8.1 的核销端点）。
     *
     * <p>缺省空串 = 未注入 → 内部端点<b>一律 401</b>（fail-closed，同 E-35 的 PROFILE 口径：
     * 「为空即 fail-closed 401，禁止免鉴权放行」）。与 {@code credit/aicore} 两个<b>出向</b> Token
     * 分属两个方向，不复用同一变量。</p>
     */
    private String internalToken = "";

    /** 启动期校验入口（{@code @ConfigurationProperties} Bean 初始化时由容器调用）。 */
    @Override
    public void afterPropertiesSet() {
        validate();
    }

    /** 绑定结果的自检：只判断「能不能装配」，不判断业务。 */
    public void validate() {
        String uri = redis.getUri();
        if (uri == null || uri.isBlank()) {
            throw new IllegalStateException(
                    "prod.redis.uri 未配置：幂等槽位与存证链尾都依赖 Redis，缺值不得启动（环境变量 PROD_REDIS_URI）");
        }
        String trimmed = uri.trim();
        if (!trimmed.startsWith("redis://") && !trimmed.startsWith("rediss://")) {
            throw new IllegalStateException(
                    "prod.redis.uri 形态非法（须以 redis:// 或 rediss:// 开头）: " + trimmed);
        }
        if (idempotency.getTtlSeconds() <= 0) {
            throw new IllegalStateException(
                    "prod.idempotency.ttl-seconds 必须为正数: " + idempotency.getTtlSeconds());
        }
        if (evidence.getTailTtlSeconds() <= 0) {
            throw new IllegalStateException(
                    "prod.evidence.tail-ttl-seconds 必须为正数: " + evidence.getTailTtlSeconds());
        }
        requireHttpBaseUrl("prod.credit.base-url", credit.getBaseUrl(), "PROD_CRED_BASE_URL");
        requireHttpBaseUrl("prod.aicore.base-url", aicore.getBaseUrl(), "PROD_AICORE_BASE_URL");
        requireHttpBaseUrl("prod.trade.base-url", trade.getBaseUrl(), "PROD_TRADE_BASE_URL");
        if (credit.getReadTimeoutMs() <= 0) {
            throw new IllegalStateException(
                    "prod.credit.read-timeout-ms 必须为正数: " + credit.getReadTimeoutMs());
        }
        if (aicore.getReadTimeoutMs() <= 0) {
            throw new IllegalStateException(
                    "prod.aicore.read-timeout-ms 必须为正数: " + aicore.getReadTimeoutMs());
        }
        if (trade.getReadTimeoutMs() <= 0) {
            throw new IllegalStateException(
                    "prod.trade.read-timeout-ms 必须为正数: " + trade.getReadTimeoutMs());
        }
        warnIfTokenMissing("prod.credit.internal-token", credit.getInternalToken(), "PROD_CRED_INTERNAL_TOKEN");
        warnIfTokenMissing("prod.aicore.internal-token", aicore.getInternalToken(),
                "PROD_AICORE_INTERNAL_TOKEN");
        warnIfTokenMissing("prod.trade.internal-token", trade.getInternalToken(), "PROD_INTERNAL_TOKEN");
        if (internalToken == null || internalToken.isBlank()) {
            log.warn("prod.internal-token 未配置：/prod/internal/** 一律返回 401 fail-closed"
                    + "（环境变量 PROD_INTERNAL_TOKEN，口径 C-18）");
        }
    }

    /** 出向基址必填且必须是 http(s)：缺值/写错协议即启动失败，不静默放过。 */
    private static void requireHttpBaseUrl(String key, String value, String envName) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(key + " 未配置：出向端口缺基址不得启动（环境变量 " + envName + "）");
        }
        String trimmed = value.trim();
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            throw new IllegalStateException(key + " 形态非法（须以 http:// 或 https:// 开头）: " + trimmed);
        }
    }

    /** E-20 内部 Token 未注入时只告警：客户端按 design D6 不发该头，不在启动期拒绝。 */
    private static void warnIfTokenMissing(String key, String value, String envName) {
        if (value == null || value.isBlank()) {
            log.warn("{} 未配置：调用出向端口时不发 X-Internal-Token（环境变量 {}）", key, envName);
        }
    }

    public RedisSettings getRedis() {
        return redis;
    }

    public IdempotencySettings getIdempotency() {
        return idempotency;
    }

    public EvidenceSettings getEvidence() {
        return evidence;
    }

    public CreditSettings getCredit() {
        return credit;
    }

    public AiCoreSettings getAicore() {
        return aicore;
    }

    /**
     * TRADE 出向配置（P-53 的评价内部读通道）。
     *
     * @return TRADE 基址 / 内部 Token / 读超时绑定
     */
    public TradeSettings getTrade() {
        return trade;
    }

    /**
     * 进向内部 Token（{@code X-Internal-Token}）；缺省空串 = 未注入，{@code /prod/internal/**} 一律 401。
     *
     * @return 期望的内部 Token（可能是空串，空串即 fail-closed）
     */
    public String getInternalToken() {
        return internalToken;
    }

    /**
     * @param internalToken 内部 Token（{@code prod.internal-token} ← {@code PROD_INTERNAL_TOKEN}）
     */
    public void setInternalToken(String internalToken) {
        this.internalToken = internalToken;
    }

    /** Redis 连接配置。 */
    public static class RedisSettings {

        /** 连接 URI；缺省本机单实例，部署时由 {@code PROD_REDIS_URI} 覆盖。 */
        private String uri = "redis://localhost:6379/0";

        public String getUri() {
            return uri;
        }

        public void setUri(String uri) {
            this.uri = uri;
        }
    }

    /** 幂等键配置。 */
    public static class IdempotencySettings {

        /** 幂等记录（槽位键 + 结果键）保留时长，秒；缺省 24h，与 {@code IdempotencyExecutor} 一致。 */
        private long ttlSeconds = 86_400L;

        public long getTtlSeconds() {
            return ttlSeconds;
        }

        public void setTtlSeconds(long ttlSeconds) {
            this.ttlSeconds = ttlSeconds;
        }
    }

    /** 存证链尾配置。 */
    public static class EvidenceSettings {

        /** 链尾键 TTL，秒；缺省 180 天（审计留痕 ≥6 个月）。 */
        private long tailTtlSeconds = 15_552_000L;

        public long getTailTtlSeconds() {
            return tailTtlSeconds;
        }

        public void setTailTtlSeconds(long tailTtlSeconds) {
            this.tailTtlSeconds = tailTtlSeconds;
        }
    }

    /** CRED 只读端口配置（C-10；基址/Token/读超时与 {@code PROD_CRED_*} 一一对应）。 */
    public static class CreditSettings {

        /** CRED 基址；缺省 {@code http://localhost:8085}（E-09 / E-19），由 {@code PROD_CRED_BASE_URL} 覆盖。 */
        private String baseUrl = "http://localhost:8085";

        /** 内部 Token（{@code X-Internal-Token}）；缺省空串 = 未注入，客户端不发该头（E-20）。 */
        private String internalToken = "";

        /** 读/连接超时，毫秒；缺省 {@code 2000}（E-21 已定档）。 */
        private int readTimeoutMs = 2_000;

        public String getBaseUrl() {
            return baseUrl;
        }

        public void setBaseUrl(String baseUrl) {
            this.baseUrl = baseUrl;
        }

        public String getInternalToken() {
            return internalToken;
        }

        public void setInternalToken(String internalToken) {
            this.internalToken = internalToken;
        }

        public int getReadTimeoutMs() {
            return readTimeoutMs;
        }

        public void setReadTimeoutMs(int readTimeoutMs) {
            this.readTimeoutMs = readTimeoutMs;
        }
    }

    /** AICORE 出向端口配置（C-11；地址/Token/读超时与 {@code PROD_AICORE_*} 一一对应）。 */
    public static class AiCoreSettings {

        /** AICORE 基址；缺省 {@code http://localhost:8083}（E-09 / E-19），由 {@code PROD_AICORE_BASE_URL} 覆盖。 */
        private String baseUrl = "http://localhost:8083";

        /** 内部 Token（{@code X-Internal-Token}）；缺省空串 = 未注入，客户端不发该头（E-20）。 */
        private String internalToken = "";

        /** 读/连接超时，毫秒；缺省 {@code 3000}（E-21 已定档；连接与读超时同值）。 */
        private int readTimeoutMs = 3_000;

        public String getBaseUrl() {
            return baseUrl;
        }

        public void setBaseUrl(String baseUrl) {
            this.baseUrl = baseUrl;
        }

        public String getInternalToken() {
            return internalToken;
        }

        public void setInternalToken(String internalToken) {
            this.internalToken = internalToken;
        }

        public int getReadTimeoutMs() {
            return readTimeoutMs;
        }

        public void setReadTimeoutMs(int readTimeoutMs) {
            this.readTimeoutMs = readTimeoutMs;
        }
    }

    /**
     * TRADE 出向端口配置（P-53；基址 / Token / 读超时）。
     *
     * <p>只用于服务端间「单品评价内部读通道」{@code GET /trade/internal/items/{itemId}/reviews}；
     * Token 复用平台内部 Token（{@code PROD_INTERNAL_TOKEN}，与 E-44 {@code TRADE_INTERNAL_TOKEN}
     * 同一 secret），不另开变量。读失败由用例降级为空聚合，不把商品详情整体打成 5xx。</p>
     */
    public static class TradeSettings {

        /** TRADE 基址；缺省 {@code http://localhost:8087}（E-09 端口），由 {@code PROD_TRADE_BASE_URL} 覆盖。 */
        private String baseUrl = "http://localhost:8087";

        /** 内部 Token（{@code X-Internal-Token}）；缺省空串 = 未注入，客户端不发该头。 */
        private String internalToken = "";

        /** 读/连接超时，毫秒；缺省 {@code 800}（须小于网关 PROD 路由的 1000ms，才能在被网关截断前完成「读失败 → 空聚合」降级）。 */
        private int readTimeoutMs = 800;

        public String getBaseUrl() {
            return baseUrl;
        }

        public void setBaseUrl(String baseUrl) {
            this.baseUrl = baseUrl;
        }

        public String getInternalToken() {
            return internalToken;
        }

        public void setInternalToken(String internalToken) {
            this.internalToken = internalToken;
        }

        public int getReadTimeoutMs() {
            return readTimeoutMs;
        }

        public void setReadTimeoutMs(int readTimeoutMs) {
            this.readTimeoutMs = readTimeoutMs;
        }
    }
}