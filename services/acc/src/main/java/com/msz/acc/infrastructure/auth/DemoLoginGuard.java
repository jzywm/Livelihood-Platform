package com.msz.acc.infrastructure.auth;

import com.msz.acc.config.AccProperties;
import com.msz.acc.infrastructure.captcha.CaptchaTestModeGuard;
import org.slf4j.Logger;

import java.util.Collection;

/**
 * 演示登录开关启动守卫（PRD 34 R1 / AC-17）。
 *
 * <ul>
 *   <li>默认关闭（{@code acc.demo-login.enabled=false}）→ 无动作；</li>
 *   <li>生产环境标识（Spring profile 以 {@code prod} 开头）下开启 → 启动失败（fail-fast）；</li>
 *   <li>开启但未配置固定口令或号码白名单 → 启动失败（不允许「开了但放行任意号码」）；</li>
 *   <li>非生产开启 → 输出一条 WARN（仅限演示/联调）。</li>
 * </ul>
 *
 * <p>告警与异常消息不包含口令值、不输出演示号码清单。</p>
 */
public final class DemoLoginGuard {

    /** 开关属性名。 */
    public static final String PROPERTY = "acc.demo-login.enabled";

    private final AccProperties.DemoLogin demoLogin;
    private final Logger log;

    public DemoLoginGuard(AccProperties.DemoLogin demoLogin, Logger log) {
        this.demoLogin = demoLogin;
        this.log = log;
    }

    public void enforce(Collection<String> activeProfiles) {
        if (!demoLogin.isEnabled()) {
            return;
        }
        if (CaptchaTestModeGuard.isProduction(activeProfiles)) {
            throw new IllegalStateException(PROPERTY + "=true 与生产环境标识（profile 以 prod 开头）同时存在："
                    + "演示登录是固定码旁路，禁止在生产启动；请设 " + PROPERTY + "=false");
        }
        if (demoLogin.getCode() == null || demoLogin.getCode().isBlank()) {
            throw new IllegalStateException(PROPERTY + "=true 但未配置 acc.demo-login.code："
                    + "必须由环境变量 DEMO_LOGIN_CODE 注入固定演示口令（不写进源码/文档）");
        }
        if (demoLogin.allowedMobiles().isEmpty()) {
            throw new IllegalStateException(PROPERTY + "=true 但未配置 acc.demo-login.mobiles："
                    + "必须由环境变量 DEMO_LOGIN_MOBILES 注入允许的演示号码清单");
        }
        log.warn("[{}] 已开启：POST /acc/auth/demo-login 将对白名单号码以固定口令签发会话。"
                + "仅限演示/联调；生产环境标识（profile 以 prod 开头）下启动会 fail-fast，上线前必须确认为 false",
                PROPERTY);
    }
}
