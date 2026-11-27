package com.msz.acc.infrastructure.logging;

import com.msz.acc.domain.service.MaskingPolicy;

import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 日志脱敏工具（2.3，SEC-08）：对文本中的凭据值、卡号/证件号/手机号脱敏，输出无明文残留。
 *
 * <p><b>凭据键脱敏（本波新增，spec「刷新令牌不落日志」）</b>：先按**敏感键**把「键 + 值」中的值
 * 整体替换为 {@value #REDACTED}——键集合见 {@link #SENSITIVE_KEYS}（含 {@code refreshToken} /
 * {@code refresh_token}）。随后再兜底处理裸 {@code Bearer <token>} 与形如 JWT 的字符串
 * （{@code eyJ...}），避免「有令牌但没有键」的日志行漏网，也覆盖被截断的令牌片段。</p>
 *
 * <p>替换顺序（评审裁决 Fix round 1，对齐 er.md §6.1/§6.4 权威口径）：
 * 先凭据键/令牌，再 18 位证件号（maskIdNo，前 4 后 4），再 15~19 位卡号（maskBankCard，前 4 后 3），
 * 最后 11 位手机号（maskMobile）——证件号优先，避免 18 位证件号被卡号规则（前 4 后 3）抢先误伤。</p>
 *
 * <p><b>不变量</b>：令牌属于凭据，不做「保留前后缀」的部分脱敏（任何前缀/后缀都不应出现在日志里），
 * 一律整值替换为 {@value #REDACTED}。</p>
 */
public final class LogMasker {

    /** 凭据类敏感键（命中即整值脱敏）；键名大小写不敏感，snake_case 一并覆盖。 */
    public static final Set<String> SENSITIVE_KEYS = Set.of(
            "refreshToken", "refresh_token",
            "accessToken", "access_token",
            "captchaToken", "captcha_token",
            "authorization", "cookie", "set-cookie",
            "token", "password", "secret");

    /** 敏感键值替换后的占位（与 assist 侧 {@code ***} 口径一致）。 */
    public static final String REDACTED = "***";

    /** 键值对形态：{@code refreshToken=xxx}、{@code "refreshToken":"xxx"}、{@code refresh_token: xxx}。 */
    private static final Pattern SENSITIVE_KEY_VALUE = Pattern.compile(
            "(?i)(\"?(?:refreshToken|refresh_token|accessToken|access_token|captchaToken|captcha_token"
                    + "|authorization|cookie|set-cookie|token|password|secret)\"?\\s*[:=]\\s*)"
                    + "(\"[^\"]*\"|'[^']*'|[^\\s,;&}]+)");

    /** 裸 Bearer 头：{@code Bearer eyJ...}（键为 authorization 时值可能只剩 Bearer）。 */
    private static final Pattern BEARER = Pattern.compile("(?i)(Bearer\\s+)[A-Za-z0-9._~+/=-]+");

    /** 形如 JWT 的字符串（含被截断的片段：{@code eyJ...} 起头即可）。 */
    private static final Pattern JWT_LIKE = Pattern.compile("eyJ[A-Za-z0-9_-]{4,}(?:\\.[A-Za-z0-9_-]+)*");

    /** 18 位证件号需为完整数字串（前后均非数字）：仅右侧负向断言会在 19 位卡号偏移 1 处命中尾 18 位导致尾数裸露。 */
    private static final Pattern ID_NO = Pattern.compile("(?<!\\d)\\d{18}(?!\\d)");
    private static final Pattern CARD = Pattern.compile("\\d{15,19}");
    private static final Pattern MOBILE = Pattern.compile("\\d{11}");

    private final MaskingPolicy policy = new MaskingPolicy();

    public String mask(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        String result = redactCredentials(text);
        result = replaceAll(result, ID_NO, policy::maskIdNo);
        result = replaceAll(result, CARD, policy::maskBankCard);
        result = replaceAll(result, MOBILE, policy::maskMobile);
        return result;
    }

    /**
     * 只做凭据脱敏（敏感键值、Bearer、JWT 形态），不碰 PII 数字。
     *
     * <p>供需要在「已确定是凭据上下文」处单独调用；{@link #mask(String)} 已包含本步骤。</p>
     */
    public String redactCredentials(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        String result = replaceSensitiveKeyValues(text);
        result = replaceGroupWithRedaction(result, BEARER);
        return replaceAll(result, JWT_LIKE, value -> REDACTED);
    }

    private static String replaceSensitiveKeyValues(String text) {
        Matcher matcher = SENSITIVE_KEY_VALUE.matcher(text);
        StringBuilder sb = new StringBuilder();
        while (matcher.find()) {
            matcher.appendReplacement(sb,
                    Matcher.quoteReplacement(matcher.group(1) + REDACTED));
        }
        matcher.appendTail(sb);
        return sb.toString();
    }

    private static String replaceGroupWithRedaction(String text, Pattern pattern) {
        Matcher matcher = pattern.matcher(text);
        StringBuilder sb = new StringBuilder();
        while (matcher.find()) {
            matcher.appendReplacement(sb,
                    Matcher.quoteReplacement(matcher.group(1) + REDACTED));
        }
        matcher.appendTail(sb);
        return sb.toString();
    }

    private static String replaceAll(String text, Pattern pattern, Function<String, String> masker) {
        Matcher matcher = pattern.matcher(text);
        StringBuilder sb = new StringBuilder();
        while (matcher.find()) {
            matcher.appendReplacement(sb, Matcher.quoteReplacement(masker.apply(matcher.group())));
        }
        matcher.appendTail(sb);
        return sb.toString();
    }
}