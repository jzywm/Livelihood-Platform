package com.msz.prod.config;

import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.ItemReviewReadPort;
import com.msz.prod.application.support.CredSubjectResolver;
import com.msz.prod.application.support.ResolvingCreditReadPort;
import com.msz.prod.infrastructure.client.AicoreClient;
import com.msz.prod.infrastructure.client.CredClient;
import com.msz.prod.infrastructure.client.TradeReviewClient;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * PROD 出向端口装配点（design D6；任务 5.2 建骨架，任务 10.1 / 10.2 落真实实现）。
 *
 * <p><b>本类装配什么</b>：{@link CreditReadPort}（CRED 只读 → {@link CredClient}）、
 * {@link AiReviewPort}（AICORE 异步提交 / 轮询 → {@link AicoreClient}）与
 * {@link ItemReviewReadPort}（TRADE 评价内部读 → {@link TradeReviewClient}）三个 Bean，
 * 以及它们依赖的 {@link ProdProperties} 绑定（{@code prod.credit.*} / {@code prod.aicore.*} /
 * {@code prod.trade.*}）。配置键的环境变量占位见 {@code application.yml}，缺省值登记在
 * {@code docs/联调口径/env.md} E-19 / E-20 / E-21（P-53 的 TRADE 出向另见回写项）。</p>
 *
 * <p><b>两个 Bean 都标 {@code @Profile("!stub")}</b>：桩源集（{@code src/stub/java}，仅
 * {@code -Pstub} 编译）里的 {@code Stub*Client} 标 {@code @Profile("stub")}，两边<b>互斥</b>——
 * {@code -Pstub} 下容器里只有桩、默认构建里只有真实客户端，不存在「两个候选」或
 * 「服务代码读环境变量选实现」的分支（design D6 / 任务 10.3 / 10.4）。</p>
 *
 * <p><b>超时口径</b>（E-21 已定）：CRED {@code 2000ms}、AICORE {@code 3000ms}，连接与读超时取同一值
 * （{@link SimpleClientHttpRequestFactory}）；超时由 {@code GlobalExceptionHandler} 统一翻
 * {@code 504} + {@code 5002}。{@code X-Internal-Token} 未配置时客户端不发该头（E-20）。</p>
 *
 * <p><b>可覆盖性</b>：三个 Bean 位保留 {@link ConditionalOnMissingBean}，测试或后续实现注册同类型
 * Bean 时自动退让，避免出现两个候选。{@code ItemReviewQuery} 经 {@code ObjectProvider} 取
 * {@link ItemReviewReadPort}：stub profile 下本类不装配该 Bean 时，评价区降级为空聚合而不是装配失败。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProdProperties.class)
public class OutboundClientConfiguration {

    /** CRED 基址配置键（{@code PROD_CRED_BASE_URL}）。 */
    public static final String CREDIT_BASE_URL_KEY = "prod.credit.base-url";

    /** CRED 内部 Token 配置键（{@code PROD_CRED_INTERNAL_TOKEN}，未配置不发头）。 */
    public static final String CREDIT_INTERNAL_TOKEN_KEY = "prod.credit.internal-token";

    /** CRED 读/连接超时配置键（{@code PROD_CRED_READ_TIMEOUT_MS}，缺省 {@code 2000}）。 */
    public static final String CREDIT_READ_TIMEOUT_KEY = "prod.credit.read-timeout-ms";

    /** AICORE 基址配置键（{@code PROD_AICORE_BASE_URL}）。 */
    public static final String AICORE_BASE_URL_KEY = "prod.aicore.base-url";

    /** AICORE 内部 Token 配置键（{@code PROD_AICORE_INTERNAL_TOKEN}，未配置不发头）。 */
    public static final String AICORE_INTERNAL_TOKEN_KEY = "prod.aicore.internal-token";

    /** AICORE 读/连接超时配置键（{@code PROD_AICORE_READ_TIMEOUT_MS}，缺省 {@code 3000}）。 */
    public static final String AICORE_READ_TIMEOUT_KEY = "prod.aicore.read-timeout-ms";

    /** TRADE 基址配置键（{@code PROD_TRADE_BASE_URL}，缺省 {@code http://localhost:8087}）。 */
    public static final String TRADE_BASE_URL_KEY = "prod.trade.base-url";

    /** TRADE 内部 Token 配置键（复用平台内部 Token {@code PROD_INTERNAL_TOKEN}）。 */
    public static final String TRADE_INTERNAL_TOKEN_KEY = "prod.trade.internal-token";

    /** TRADE 读/连接超时配置键（{@code PROD_TRADE_READ_TIMEOUT_MS}，缺省 {@code 2000}）。 */
    public static final String TRADE_READ_TIMEOUT_KEY = "prod.trade.read-timeout-ms";

    /**
     * CRED 只读端口（任务 10.1 的 {@link CredClient} 外面包一层主体号解析装饰器）：
     * 只读信用分 / 红黑榜，CRED {@code 404} 按「无信用分」降级，超时 {@code 504} + {@code 5002}。
     *
     * <p><b>为什么在这里包装饰器</b>（design D3 / 任务 3.2）：解析点落在 {@link CreditReadPort}
     * 的边界上，六个调用面（商品详情 / 选品广场 / 供应商档案 / 决策辅助 / 秒杀列表与详情）注入的
     * 仍是本接口，<b>一行代码都不用改</b>，也不存在「逐调用点手拼主体号」的可能——那是 P-50 的教训。
     * 解析不出权威主体号时，装饰器直接返回「无信用分」，<b>不发请求、不折 504</b>（fail-closed，P-66）。</p>
     *
     * @param properties CRED 基址 / 内部 Token / 读超时绑定
     * @param resolvers  主体号解析点（唯一换算落点，当前按 P-66 恒为未解析）
     * @return CRED 只读端口（已带解析）
     */
    @Bean
    @Profile("!stub")
    @ConditionalOnMissingBean(CreditReadPort.class)
    public CreditReadPort creditReadPort(ProdProperties properties,
                                         ObjectProvider<CredSubjectResolver> resolvers) {
        ProdProperties.CreditSettings settings = properties.getCredit();
        CredClient client = new CredClient(
                restClient(settings.getBaseUrl(), settings.getReadTimeoutMs()),
                settings.getInternalToken());
        CredSubjectResolver resolver = resolvers.getIfAvailable();
        // 解析器是 @Service（组件扫描注册）；仅在「不扫描本包」的测试上下文里可能缺席，
        // 此时不包装——生产与集成上下文一定有它，缺它才是真问题（由启动失败暴露）。
        return resolver == null ? client : new ResolvingCreditReadPort(client, resolver);
    }

    /**
     * AICORE 出向端口（任务 10.2 的 {@link AicoreClient}）：视觉审核 / OCR 异步提交与任务轮询；
     * 通道失败 {@code 502} + {@code 4003} 转人工、超时 {@code 504} + {@code 5002}，不改写商品终态。
     *
     * @param properties AICORE 基址 / 内部 Token / 读超时绑定
     * @return AICORE 出向端口
     */
    @Bean
    @Profile("!stub")
    @ConditionalOnMissingBean(AiReviewPort.class)
    public AiReviewPort aiReviewPort(ProdProperties properties) {
        ProdProperties.AiCoreSettings settings = properties.getAicore();
        return new AicoreClient(
                restClient(settings.getBaseUrl(), settings.getReadTimeoutMs()),
                settings.getInternalToken());
    }

    /**
     * TRADE 评价内部读端口（P-53 的 {@link TradeReviewClient}）：只读聚合单品评价；
     * 通道失败由用例降级为 {@code reviewCount=0} 的合法空聚合（D28/D29），不整体 5xx。
     *
     * @param properties TRADE 基址 / 内部 Token / 读超时绑定
     * @return TRADE 评价只读端口
     */
    @Bean
    @Profile("!stub")
    @ConditionalOnMissingBean(ItemReviewReadPort.class)
    public ItemReviewReadPort itemReviewReadPort(ProdProperties properties) {
        ProdProperties.TradeSettings settings = properties.getTrade();
        return new TradeReviewClient(
                restClient(settings.getBaseUrl(), settings.getReadTimeoutMs()),
                settings.getInternalToken());
    }

    /**
     * 出向 {@code RestClient}：base URL + 连接/读超时同值（E-21）。
     *
     * <p>不把 {@code RestClient} 声明成 Bean：它是通用客户端，暴露成 Bean 会让其它客户端误用同一
     * base URL / Token；每个端口各建一个。</p>
     */
    private static RestClient restClient(String baseUrl, int timeoutMs) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(timeoutMs);
        requestFactory.setReadTimeout(timeoutMs);
        return RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .build();
    }
}