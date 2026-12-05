package com.msz.trade.config;

import com.msz.trade.application.port.DeliveryCommand;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * TRADE 出向依赖的属性绑定（design D3 / D11 / E-43 / E-44 / E-45 / E-60 / E-61；只读 {@code application.yml}）。
 *
 * <p><b>绑定范围</b>：{@code trade.internal-token}（E-44，出向 CRED / PROFILE / PROD 内部读 / DELIVERY 的
 * {@code X-Internal-Token}）、{@code trade.prod.*} / {@code trade.cred.*} / {@code trade.profile.*} /
 * {@code trade.delivery.*} 的地址与读超时，以及 {@code trade.delivery.rider-account-id}（E-61）。
 * {@code trade.fee-rate} / {@code idempotency-ttl} / {@code instance-id} / {@code worker-id} /
 * {@code schedule.*} 由各自的属性类绑定，本类不声明——{@code @ConfigurationProperties} 默认忽略未知字段，
 * 不会因同前缀的其它键绑定失败。</p>
 *
 * <p><b>超时口径</b>（Ruling 4 / E-45 / E-60）：读超时取各自的 {@code read-timeout-ms}（缺省 2000，
 * 由装配侧兜底）；连接超时是代码常量 1000ms（{@code TradeOutboundConfiguration}），
 * <b>不新增环境变量</b>。{@code trade.delivery.read-timeout-ms} 即 E-60 的
 * {@code TRADE_DELIVERY_READ_TIMEOUT_MS}：配送不能拖慢下单响应，超时后按「未建」降级。</p>
 *
 * <p><b>为什么是 record</b>：构造器绑定、不可变，属性只在启动时读一次；不提供 setter，
 * 避免运行期被改写（07 号 G-15：{@code @ConfigurationProperties} 落 {@code config/}）。</p>
 *
 * @param internalToken 内部 Token（E-44，一个变量多用：入向守卫 + 出向 CRED / PROFILE / PROD 内部 / DELIVERY）
 * @param prod          PROD 出向（商品读 fail-closed；内部读同 base URL）
 * @param cred          CRED 出向（评分事件，best-effort）
 * @param profile       PROFILE 出向（行为事件，best-effort）
 * @param delivery      DELIVERY 出向（内部建单，best-effort；E-60 / E-61）
 */
@ConfigurationProperties(prefix = "trade")
public record TradeOutboundProperties(
        String internalToken,
        ProdEndpoint prod,
        CredEndpoint cred,
        ProfileEndpoint profile,
        DeliveryEndpoint delivery) {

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

    /**
     * DELIVERY 出向地址、读超时与演示骑手账号（E-60 / E-61）。
     *
     * @param baseUrl         DELIVERY 服务间直连基址（E-60，缺省 {@code http://localhost:8084}）
     * @param readTimeoutMs   读超时毫秒（E-60 {@code TRADE_DELIVERY_READ_TIMEOUT_MS}，缺省 2000）
     * @param riderAccountId  演示骑手账号（E-61 {@code TRADE_DELIVERY_RIDER_ACCOUNT_ID}，缺省 20001；
     *                        缺失/非正数时按 {@link DeliveryCommand#DEFAULT_RIDER_ACCOUNT_ID} 兜底）
     */
    public record DeliveryEndpoint(String baseUrl, int readTimeoutMs, long riderAccountId) {

        /**
         * 生效的演示骑手账号：未配置（0/负数）时取 E-61 的缺省值 20001。
         *
         * @return 演示骑手账号（恒为正数）
         */
        public long effectiveRiderAccountId() {
            return riderAccountId > 0L ? riderAccountId : DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID;
        }
    }
}