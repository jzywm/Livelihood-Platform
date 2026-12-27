package com.msz.acc.application;

import com.msz.acc.config.AccProperties;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.auth.AuthException;
import org.slf4j.Logger;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Set;

/**
 * 演示登录业务编排（PRD 34 R1 / AC-02 / AC-17）。
 *
 * <p>开关关闭时抛「对象不存在」类业务错误（映射 404），入口表现为不存在且不泄露实现信息；
 * 开启时仅接受白名单内的种子登记号码 + 固定演示口令（常量时间比较），口令错误/号码未登记统一
 * 401（不区分失败原因）。成功后复用 {@link SessionFlow#demoLogin(String)} 的既有账户校验、
 * 会话族与令牌签发链路，并写一条 {@code demo_login} 审计（账号标识、时间、来源；不含口令）。</p>
 *
 * <p><b>口令不落日志</b>：本类与审计只记录账户 ID、脱敏号码、来源与时间，绝不记录请求口令或
 * 期望口令；配置缺失时按关闭处理（启动守卫已先行 fail-fast）。</p>
 */
public final class DemoLoginFlow {

    /** 审计事件名（PRD R1 要求的 demo_login 标记）。 */
    public static final String AUDIT_DEMO_LOGIN = "demo_login";

    private static final int MAX_SOURCE_LENGTH = 128;

    private final DemoLoginOperations sessionFlow;
    private final AccProperties properties;
    private final Clock clock;
    private final Logger auditLog;

    public DemoLoginFlow(DemoLoginOperations sessionFlow, AccProperties properties, Clock clock, Logger auditLog) {
        this.sessionFlow = sessionFlow;
        this.properties = properties;
        this.clock = clock;
        this.auditLog = auditLog;
    }

    /**
     * 执行演示登录。
     *
     * @param mobile 演示号码（必须是白名单成员）
     * @param code   演示固定口令（来自请求体，不记录日志）
     * @param source 请求来源（IP/代理首段，可为 null）
     */
    public SessionFlow.LoginOutcome login(String mobile, String code, String source) {
        AccProperties.DemoLogin config = properties.getDemoLogin();
        if (!config.isEnabled() || config.getCode() == null || config.getCode().isBlank()
                || config.allowedMobiles().isEmpty()) {
            // 关闭（或配置不完整）时与「入口不存在」同口径：404 + 通用文案，不暴露任何实现信息
            throw new AccBusinessException(3006, "对象不存在");
        }
        Set<String> allowed = config.allowedMobiles();
        if (mobile == null || code == null || !allowed.contains(mobile)
                || !constantTimeEquals(code, config.getCode())) {
            throw new AuthException("演示账号或口令无效");
        }
        SessionFlow.LoginOutcome outcome = sessionFlow.demoLogin(mobile);
        auditLog.info("event={} accountId={} mobile={} source={} at={}", AUDIT_DEMO_LOGIN, outcome.accountId(),
                maskMobile(mobile), sanitizeSource(source), clock.instant());
        return outcome;
    }

    private static boolean constantTimeEquals(String actual, String expected) {
        return MessageDigest.isEqual(actual.getBytes(StandardCharsets.UTF_8),
                expected.getBytes(StandardCharsets.UTF_8));
    }

    /** 号码脱敏：仅保留前 3 位与后 4 位（不落完整演示号码）。 */
    static String maskMobile(String mobile) {
        if (mobile == null || mobile.length() < 7) {
            return "***";
        }
        return mobile.substring(0, 3) + "****" + mobile.substring(mobile.length() - 4);
    }

    /** 来源字段去 CR/LF（防日志注入）并截断；不记录 Cookie/Authorization 等凭据。 */
    static String sanitizeSource(String source) {
        if (source == null || source.isBlank()) {
            return "unknown";
        }
        String cleaned = source.replace('\r', '_').replace('\n', '_').trim();
        return cleaned.length() > MAX_SOURCE_LENGTH ? cleaned.substring(0, MAX_SOURCE_LENGTH) : cleaned;
    }
}
