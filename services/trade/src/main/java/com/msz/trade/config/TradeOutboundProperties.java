package com.msz.trade.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * TRADE 出向依赖的属性绑定（design D11 / E-43 / E-45；只读 {@code application.yml}，不改键）。
 *
 * <p><b>绑定范围</b>：{@code trade.internal-token}（E-44，出向 CRED / PROFILE 的
 * {@code X-Internal-Token}）与 {@code trade.prod.*} / {@code trade.cred.*} / {@code trade.profile.*}
 * 的 {@code base-url} + {@code read-timeout-ms}。{@code trade.fee-rate} / {@code idempotency-ttl} /
 * {@code instance-id} / {@code worker-id} 由后续组各自绑定，本类不声明——
 * {@code @ConfigurationProperties} 默认忽略未知字段，不会因同前缀的其它键绑定失败。</p>
 *
 * <p><b>超时口径</b>（Ruling 4 / E-45）：读超时取各自的 {@code read-timeout-ms}（缺省 2000，
 * 由装配侧兜底）；连接超时是代码常量 1000ms（{@code TradeOutboundConfiguration}），
 * <b>不新增环境变量</b>。DELIVERY / SETTLE 本期是桩，不登记地址与超时（E-45 明示）。</p>
 *
 * <p><b>为什么是 record</b>：构造器绑定、不可变，属性只在启动时读一次；不提供 setter，
 * 避免运行期被改写（07 号 G-15：{@code @ConfigurationProperties} 落 {@code config/}）。</p>
 *
 * @param internalToken 内部 Token（E-44，一个变量两用：入向守卫 + 出向 CRED / PROFILE）
 * @param prod          PROD 出向（商品读，fail-closed）
 * @param cred          CRED 出向（评分事件，best-effort）
 * @param profile       PROFILE 出向（行为事件，best-effort）
 */
@ConfigurationProperties(prefix = "trade")
public record TradeOutboundProperties(
        String internalToken,
        ProdEndpoint prod,
        CredEndpoint cred,
        ProfileEndpoint profile) {

    /**
     * 单个出向依赖的地址与读超时。
     *
     * @param baseUrl       服务间直连基址（不经网关，E-43）
     * @param readTimeoutMs 读超时毫秒（E-45，缺省 2000）
     */
    public record ProdEndpoint(String baseUrl, int readTimeoutMs) {
    }

    /**
     * CRED 出向地址与读超时。
     *
     * @param baseUrl       服务间直连基址（E-43）
     * @param readTimeoutMs 读超时毫秒（E-45，缺省 2000）
     */
    public record CredEndpoint(String baseUrl, int readTimeoutMs) {
    }

    /**
     * PROFILE 出向地址与读超时。
     *
     * @param baseUrl       服务间直连基址（E-43）
     * @param readTimeoutMs 读超时毫秒（E-45，缺省 2000）
     */
    public record ProfileEndpoint(String baseUrl, int readTimeoutMs) {
    }
}
