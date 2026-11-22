package com.msz.profile.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 画像服务配置载体（前缀 {@code profile}）。
 *
 * <p>本类只做绑定与默认值，不含业务判断；两项敏感值都由环境变量注入，仓库内不落真实值：
 * <ul>
 *   <li>{@code profile.internal-token} ← {@code PROFILE_INTERNAL_TOKEN}（design D4，头名
 *       {@code X-Internal-Token}，只守卫 {@code /profile/internal/**}）；</li>
 *   <li>{@code profile.crypto-key} ← {@code PROFILE_CRYPTO_KEY}（design D3，AES-256-GCM 密钥，
 *       开发期由 FixedKeyProvider 读取，生产走 KMS）。</li>
 * </ul>
 *
 * <p>端口与数据源不在此处：端口复用 Spring 的 {@code server.port}（{@code SERVER_PORT}），
 * 数据源与 Flyway 走 Spring 原生键位 {@code spring.datasource.*} / {@code spring.flyway.*}
 * （见 {@code application.yml}）。</p>
 */
@ConfigurationProperties(prefix = "profile")
public class ProfileProperties {

    /** 服务端间共享内部 Token；未配置时过滤器 fail-closed（一律 401）。 */
    private String internalToken = "";

    /** 画像标签加密密钥（AES-256-GCM）；未配置时依赖加密的装配必须启动即失败（R-03）。 */
    private String cryptoKey = "";

    public String getInternalToken() {
        return internalToken;
    }

    public void setInternalToken(String internalToken) {
        this.internalToken = internalToken;
    }

    public String getCryptoKey() {
        return cryptoKey;
    }

    public void setCryptoKey(String cryptoKey) {
        this.cryptoKey = cryptoKey;
    }
}