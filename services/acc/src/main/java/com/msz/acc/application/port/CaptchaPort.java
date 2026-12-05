package com.msz.acc.application.port;

/**
 * 人机验证端口（S5 提供真实适配）：挑战下发 / 校验下发 verifyToken / 一次性消费 captchaToken。
 * 挑战号使用 {@code cap_} 前缀（er.md §6.6）。
 */
public interface CaptchaPort {

    /** 下发挑战：type 为空时缺省 SLIDER；返回挑战号（cap_ 前缀）。 */
    String createChallenge(String type);

    /** 校验挑战，成功后返回一次性凭证 verifyToken。 */
    CaptchaVerificationResult verify(String captchaId, Integer offsetX, String code);

    /** 一次性消费注册回填的 captchaToken；无效/已用 → AccBusinessException(1003)。 */
    void consumeToken(String captchaToken);

    /**
     * 按挑战读取正确答案（**仅测试模式**，spec `acc-session`「人机验证测试可见性的受控开关」）：
     * 开启时返回该挑战的正确答案（不消费、不改变校验语义）；关闭、挑战不存在或已过期 → {@code null}，
     * 调用方据此表现为「入口不存在」。压测/联调专用，非产品契约。
     */
    CaptchaAnswer testAnswer(String captchaId);
}
