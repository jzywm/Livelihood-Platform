package com.msz.acc.application.port;

/**
 * 人机验证校验结果（A 位）：{@code success} 是否通过；{@code verifyToken} 通过后下发的一次性凭证（5 分钟有效）。
 *
 * <p>类名取 {@code CaptchaVerificationResult}：带 {@code Result} 后缀符合 A 位命名口径，且与契约 schema
 * {@code CaptchaVerifyResult} 不同名——原端口类型与契约同名，属 R3 违规（govern-acc-pojo design D7 / tasks 1.13）。</p>
 */
public record CaptchaVerificationResult(boolean success, String verifyToken) {
}
