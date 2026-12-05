package com.msz.acc.application.port;

/**
 * 人机验证挑战的正确答案（测试模式专用，spec `acc-session`「人机验证测试可见性的受控开关」）。
 *
 * <p>{@code answer} 为**字符串**：{@code SLIDER} 为期望偏移量（整数文本，回填
 * {@code /acc/captcha/verify} 的 {@code offsetX}），{@code IMAGE} 为图形验证码字符（回填
 * {@code /acc/captcha/verify} 的 {@code code}）；{@code type} 供调用方选择回填字段。</p>
 *
 * <p>仅在 {@code acc.captcha.test-mode=true} 时由 {@link CaptchaPort#testAnswer(String)} 返回；
 * 关闭时返回 {@code null}（能力不可见），HTTP 层表现为入口不存在（404）。</p>
 */
public record CaptchaAnswer(String type, String answer) {
}