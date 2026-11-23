package com.msz.profile.config;

import com.msz.profile.application.port.MinorStatusPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 未成年人标识端口的装配（任务 4.3 / R5）。
 *
 * <p><b>当前口径：默认实现恒 {@code false}</b>——本服务拿不到可信的未成年标识，也<b>不</b>自造年龄规则
 * 或推断（{@code er.md} §3；R-07 / C7）。身份域（ACC）提供出生日期 / 监护关系后，把这里的
 * {@link #minorStatusPort()} 换成真实实现即可：{@code GET /profile/me/habits} 会自动按
 * {@link MinorStatusPort#isMinor(long)} 返回空列表，应用层无需改动。</p>
 *
 * <p><b>启动期出声</b>：默认实现下记一条 INFO（只在装配时一次），声明「未成年人闸门当前不可用」，
 * 避免把「未知」静默当成「已识别为成年」。</p>
 */
@Configuration(proxyBeanMethods = false)
public class ProfileMinorConfiguration {

    private static final Logger log = LoggerFactory.getLogger(ProfileMinorConfiguration.class);

    /**
     * 未成年人标识端口：默认恒 {@code false}（待身份域提供后接入，见类注释）。
     *
     * @return 端口实现（对任何账户都返回「未识别」）
     */
    @Bean
    public MinorStatusPort minorStatusPort() {
        log.info("MinorStatusPort 使用默认实现（恒 false）：待身份域提供可信未成年标识后接入（R5）");
        return accountId -> false;
    }
}