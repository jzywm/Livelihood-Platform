package com.msz.acc.infrastructure.captcha;

import org.slf4j.Logger;

import java.util.Collection;
import java.util.Locale;

/**
 * 人机验证测试模式启动守卫（spec `acc-session`「人机验证测试可见性的受控开关」，design D1）。
 *
 * <p>四条安全约束在启动期**统一判定**，不散落到各端点：</p>
 *
 * <ol>
 *   <li><b>默认关闭</b>：{@code acc.captcha.test-mode} 缺省 {@code false}，此时守卫无任何动作；</li>
 *   <li><b>生产 fail-fast</b>：生产环境标识（Spring profile 以 {@code prod} 开头，如 {@code prod} /
 *       {@code production} / {@code prod-cn}）下开启 → 抛
 *       {@link IllegalStateException}，Spring 上下文刷新失败、进程不进入服务状态；</li>
 *   <li><b>不削弱验证链路</b>：本开关只放行「读答案」，挑战仍由 {@code CaptchaService#verify} 真实校验、
 *       {@code verifyToken} 仍一次性消费（由服务实现保证，守卫不参与）；</li>
 *   <li><b>启动告警</b>：非生产环境开启 → 启动日志输出**一条** WARN，写明仅限压测/联调。</li>
 * </ol>
 *
 * <p>生产环境标识取 Spring 的 profile **前缀** {@code prod}（{@code SPRING_PROFILES_ACTIVE=prod*}，
 * 部署时按需写 {@code prod} / {@code production} / {@code prod-cn}），与本仓其它服务的环境标识
 * 口径一致；大小写不敏感。判定用前缀而非精确相等，避免生产换了 profile 名就只告警、不 fail-fast。</p>
 *
 * <p>落位：无业务不变量、纯启动期技术校验，随 {@link CaptchaService} 归 {@code infrastructure/captcha}
 * （07 号规范 G-15：{@code config/} 只放装配 Bean）。</p>
 */
public final class CaptchaTestModeGuard {

    /** 开关属性名（对外唯一标识，告警与异常消息都引用它）。 */
    public static final String PROPERTY = "acc.captcha.test-mode";

    /** 生产环境标识前缀（Spring profile 以它开头即视为生产；{@code prod*}）。 */
    public static final String PRODUCTION_PROFILE = "prod";

    private final boolean testMode;
    private final Logger log;

    public CaptchaTestModeGuard(boolean testMode, Logger log) {
        this.testMode = testMode;
        this.log = log;
    }

    /**
     * 执行启动期判定：关闭时直接返回；生产标识下开启即抛异常；其余开启场景输出一条 WARN。
     *
     * @param activeProfiles 当前激活的 Spring profile（可为 null/空）
     * @throws IllegalStateException 生产环境标识下开启测试模式
     */
    public void enforce(Collection<String> activeProfiles) {
        if (!testMode) {
            return;
        }
        if (isProduction(activeProfiles)) {
            throw new IllegalStateException(PROPERTY + "=true 与生产环境标识（profile 以 " + PRODUCTION_PROFILE
                    + " 开头，如 prod / production / prod-cn）同时存在：测试模式会暴露挑战答案，禁止在生产启动。"
                    + "请去掉 spring.profiles.active=" + PRODUCTION_PROFILE + "*"
                    + " 或设 " + PROPERTY + "=false");
        }
        log.warn("[{}] 已开启：GET /acc/captcha/test-answer 将按挑战返回正确答案。"
                        + "仅限压测/联调；生产环境标识（profile 以 {} 开头）下启动会 fail-fast，上线前必须确认为 false",
                PROPERTY, PRODUCTION_PROFILE);
    }

    /**
     * 当前是否运行于生产环境标识：任一激活 profile 去空白、转小写后以 {@code prod} 开头即视为生产
     * （{@code prod} / {@code production} / {@code prod-cn} 均命中）；{@code dev} / {@code stub} /
     * {@code test} 等不命中。
     */
    public static boolean isProduction(Collection<String> activeProfiles) {
        if (activeProfiles == null) {
            return false;
        }
        for (String profile : activeProfiles) {
            if (profile == null) {
                continue;
            }
            String normalized = profile.trim().toLowerCase(Locale.ROOT);
            if (normalized.startsWith(PRODUCTION_PROFILE)) {
                return true;
            }
        }
        return false;
    }
}