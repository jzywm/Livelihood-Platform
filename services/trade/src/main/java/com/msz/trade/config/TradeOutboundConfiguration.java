package com.msz.trade.config;

import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.StockBackfillPort;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.infrastructure.client.CredScoreClient;
import com.msz.trade.infrastructure.client.HttpDeliveryPort;
import com.msz.trade.infrastructure.client.NoopSplitPort;
import com.msz.trade.infrastructure.client.NoopStockBackfillPort;
import com.msz.trade.infrastructure.client.ProdItemClient;
import com.msz.trade.infrastructure.client.ProfileEventClient;
import com.msz.trade.infrastructure.client.SeckillVoucherClient;
import com.msz.trade.infrastructure.client.SellerAccountClient;
import com.msz.trade.infrastructure.client.SupplierPickupClient;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;

/**
 * TRADE 出向端口装配点（任务 4.3 / 5.1 / 5.2 / 5.3 / 3.3；design D3 / D9 / D10 / D11）。
 *
 * <p><b>装配什么</b>：八个端口 Bean——{@link ProdItemPort}（PROD 商品读）、
 * {@link SellerAccountPort}（PROD 卖家账户权威映射，任务 7.2）、
 * {@link SupplierPickupPort}（PROD 取货点权威读，任务 3.3 / C-21）、
 * {@link StockBackfillPort}（库存回补默认桩，任务 6.1）、
 * {@link CredScorePort}（CRED 评分事件）、{@link ProfileEventPort}（PROFILE 行为事件）、
 * {@link SplitPort}（分账桩）、{@link DeliveryPort}（DELIVERY 真实建单适配器，任务 3.3 / C-20），
 * 以及它们依赖的 {@link TradeOutboundProperties} 绑定（{@code trade.*}）。</p>
 *
 * <p><b>超时</b>（Ruling 4 / E-45 / E-60）：连接超时固定 {@value #CONNECT_TIMEOUT_MS}ms
 * （代码常量，<b>不入环境变量</b>）；读超时取各依赖的 {@code trade.*.read-timeout-ms}，
 * 缺省 {@value #DEFAULT_READ_TIMEOUT_MS}ms。SETTLE 不出向，不建 {@code RestClient}。</p>
 *
 * <p><b>可替换性</b>：八个 Bean 都标 {@link ConditionalOnMissingBean}；测试或后续组注册同类型
 * Bean（W4/W5 的 Failing* / Recording* 替身）时自动退让，不会出现两个候选。
 * {@code RestClient} <b>不</b>声明成 Bean：它是通用客户端，暴露成 Bean 会让
 * 其它客户端误用同一 base URL / Token，每个端口各建一个（与 prod 同口径）。</p>
 *
 * <p><b>启动期不连外网</b>：{@code RestClient} 与各客户端的创建都不发请求、不取连接，
 * 本机无 PROD / CRED / PROFILE / DELIVERY 也能起服务（测试与本机联调前提）。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(TradeOutboundProperties.class)
public class TradeOutboundConfiguration {

    /** 连接超时（design D11：代码常量 1000ms，不入环境变量）。 */
    static final int CONNECT_TIMEOUT_MS = 1000;

    /** 读超时缺省（Ruling 4 / E-45：2000ms；属性缺失时的兜底，不新增环境变量）。 */
    static final int DEFAULT_READ_TIMEOUT_MS = 2000;

    /** CRED / PROFILE 内部 Token 配置键（E-44）。 */
    static final String INTERNAL_TOKEN_KEY = "trade.internal-token";

    /**
     * PROD 商品读端口（任务 5.1）：fail-closed，404 → 3006、超时 / 5xx / 连不上 → 5002。
     *
     * @param properties 出向属性（PROD base URL / 读超时）
     * @return PROD 商品读端口
     */
    @Bean
    @ConditionalOnMissingBean(ProdItemPort.class)
    public ProdItemPort prodItemPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.ProdEndpoint endpoint = properties.prod();
        return new ProdItemClient(restClient("trade.prod.base-url", endpoint == null ? null : endpoint.baseUrl(),
                endpoint == null ? 0 : endpoint.readTimeoutMs()));
    }

    /**
     * 秒杀凭证核销端口（任务 8.2 / design D6 / C-18）：与商品读共用 PROD base URL 与读超时，
     * 鉴权改用 {@code X-Internal-Token}（E-44，内部 operation）。
     *
     * <p>失败语义 fail-closed：业务性失败 {@code 3007}、依赖不可达/超时/5xx {@code 5002}
     * （Ruling 5；不降级为「核销成功」，否则同一凭证可被二次消费）。</p>
     *
     * @param properties 出向属性（PROD base URL / 读超时 / 内部 Token）
     * @return 秒杀凭证核销端口
     */
    @Bean
    @ConditionalOnMissingBean(SeckillVoucherPort.class)
    public SeckillVoucherPort seckillVoucherPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.ProdEndpoint endpoint = properties.prod();
        return new SeckillVoucherClient(
                restClient("trade.prod.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * CRED 评分事件端口（任务 5.2）：best-effort，失败只记 WARN、不回滚互评。
     *
     * @param properties 出向属性（CRED base URL / 读超时 / 内部 Token）
     * @return CRED 评分事件端口
     */
    @Bean
    @ConditionalOnMissingBean(CredScorePort.class)
    public CredScorePort credScorePort(TradeOutboundProperties properties) {
        TradeOutboundProperties.CredEndpoint endpoint = properties.cred();
        return new CredScoreClient(
                restClient("trade.cred.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * PROFILE 行为事件端口（任务 5.3）：best-effort，失败只记 WARN、不阻断交易。
     *
     * @param properties 出向属性（PROFILE base URL / 读超时 / 内部 Token）
     * @return PROFILE 行为事件端口
     */
    @Bean
    @ConditionalOnMissingBean(ProfileEventPort.class)
    public ProfileEventPort profileEventPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.ProfileEndpoint endpoint = properties.profile();
        return new ProfileEventClient(
                restClient("trade.profile.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * 卖家账户权威映射端口（任务 7.2 / design D5 / C-19）：与商品读共用 PROD base URL 与读超时，
     * 鉴权用 {@code X-Internal-Token}（内部 operation）。
     *
     * <p>失败语义 fail-closed：未绑定 / {@code DISABLED} / 超时 / {@code 5xx} / 响应不可解析
     * → {@code 5002}（HTTP 504），调用方据此不落单；<b>没有</b>任何猜账户号的兜底分支。</p>
     *
     * @param properties 出向属性（PROD base URL / 读超时 / 内部 Token）
     * @return 卖家账户映射端口
     */
    @Bean
    @ConditionalOnMissingBean(SellerAccountPort.class)
    public SellerAccountPort sellerAccountPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.ProdEndpoint endpoint = properties.prod();
        return new SellerAccountClient(
                restClient("trade.prod.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * 库存回补出口默认实现（任务 6.1 / design D7 / P-30）：只记「回补待定 P-30」、返回未执行。
     *
     * <p>替换成真实实现时只换这个 Bean，取消/超时关单的调用点与「同一订单只调用一次」的
     * 幂等由 {@code application/order/StockBackfillOutlet} 保持不变。</p>
     *
     * @return 回补出口（桩）
     */
    @Bean
    @ConditionalOnMissingBean(StockBackfillPort.class)
    public StockBackfillPort stockBackfillPort() {
        return new NoopStockBackfillPort();
    }

    /**
     * 分账桩（任务 4.3 / design D10）：只记「分账未执行」、返回 {@code executed=false}、不阻断验收。
     *
     * @return 分账端口（桩；SETTLE 契约补齐后由真实适配器替换）
     */
    @Bean
    @ConditionalOnMissingBean(SplitPort.class)
    public SplitPort splitPort() {
        return new NoopSplitPort();
    }

    /**
     * 建配送单端口（任务 3.3 / design D3 / 口径 C-20）：真实 DELIVERY 内部建单适配器。
     *
     * <p>请求头 {@code X-Internal-Token}（E-44）+ {@code Idempotency-Key: trade-delivery:<orderId>}，
     * 读超时取 {@code trade.delivery.read-timeout-ms}（E-60 {@code TRADE_DELIVERY_READ_TIMEOUT_MS}，
     * 缺省 {@value #DEFAULT_READ_TIMEOUT_MS}ms），连接超时 {@value #CONNECT_TIMEOUT_MS}ms。
     * 失败语义 best-effort：5xx / 读超时 / 连接失败 / 响应不可解析一律 WARN 后返回「未建」，
     * <b>不阻断下单、不回滚、不重试</b>（异常在适配器内吞掉，本 Bean 的创建也不发请求）。</p>
     *
     * @param properties 出向属性（DELIVERY base URL / 读超时 / 内部 Token）
     * @return 建配送单端口（真实 HTTP 适配器）
     */
    @Bean
    @ConditionalOnMissingBean(DeliveryPort.class)
    public DeliveryPort deliveryPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.DeliveryEndpoint endpoint = properties.delivery();
        return new HttpDeliveryPort(
                restClient("trade.delivery.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * 供应商取货点读端口（任务 3.3 / design D1 / 口径 C-21）：与商品读共用 PROD base URL 与读超时，
     * 鉴权用 {@code X-Internal-Token}（内部 operation）。
     *
     * <p>失败语义 best-effort：未绑定 {@code 404}、{@code pickup=null}、{@code DISABLED}、
     * 读超时 / {@code 5xx} / 响应不可解析一律折成 {@code null}（「无取货点」）→ 调用方跳过建单，
     * 订单照常成功；<b>没有</b>任何地理编码或默认坐标的兜底分支。</p>
     *
     * @param properties 出向属性（PROD base URL / 读超时 / 内部 Token）
     * @return 取货点读端口
     */
    @Bean
    @ConditionalOnMissingBean(SupplierPickupPort.class)
    public SupplierPickupPort supplierPickupPort(TradeOutboundProperties properties) {
        TradeOutboundProperties.ProdEndpoint endpoint = properties.prod();
        return new SupplierPickupClient(
                restClient("trade.prod.base-url", endpoint == null ? null : endpoint.baseUrl(),
                        endpoint == null ? 0 : endpoint.readTimeoutMs()),
                properties.internalToken());
    }

    /**
     * 出一个向 {@link RestClient}：base URL + 连接超时 1000ms + 读超时（缺省 2000ms）。
     *
     * @param baseUrlKey   配置键名（仅用于缺失时的报错定位，如 {@code trade.prod.base-url}）
     * @param baseUrl      基址（E-43）
     * @param readTimeoutMs 读超时（≤0 时取 {@value #DEFAULT_READ_TIMEOUT_MS}）
     * @return 绑定 base URL 与超时的客户端
     * @throws IllegalStateException 基址缺失（启动即失败，避免带着空地址上线）
     */
    private static RestClient restClient(String baseUrlKey, String baseUrl, int readTimeoutMs) {
        if (!StringUtils.hasText(baseUrl)) {
            throw new IllegalStateException("缺少配置 " + baseUrlKey + "（E-43：服务间直连基址必填）");
        }
        int timeout = readTimeoutMs > 0 ? readTimeoutMs : DEFAULT_READ_TIMEOUT_MS;
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(CONNECT_TIMEOUT_MS);
        requestFactory.setReadTimeout(timeout);
        return RestClient.builder()
                .baseUrl(baseUrl.trim())
                .requestFactory(requestFactory)
                .build();
    }
}
