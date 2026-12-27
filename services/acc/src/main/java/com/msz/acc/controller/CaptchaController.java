package com.msz.acc.controller;

import com.msz.acc.application.port.CaptchaAnswer;
import com.msz.acc.application.port.CaptchaChallenge;
import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.CaptchaVerificationResult;
import com.msz.acc.domain.model.CaptchaType;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.captcha.CaptchaService;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.common.api.Envelope;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.time.Instant;

/**
 * 人机验证接口（openapi /acc/captcha、/acc/captcha/verify）：挑战下发不含答案；
 * 校验错误/过期返回 success=false 不抛异常。
 */
@RestController
public class CaptchaController {

    private final CaptchaPort captchaPort;
    private final Clock clock;

    public CaptchaController(CaptchaPort captchaPort, Clock clock) {
        this.captchaPort = captchaPort;
        this.clock = clock;
    }

    @GetMapping("/acc/captcha")
    public Envelope<CaptchaChallengeView> challenge(@RequestParam(required = false) String type,
                                                    HttpServletRequest request) {
        CaptchaType resolved = resolveType(type);
        CaptchaChallenge challenge = captchaPort.createDetailedChallenge(resolved.name());
        return Envelope.ok(CaptchaChallengeView.of(challenge, resolved,
                clock.instant().plusSeconds(CaptchaService.TTL_SECONDS)), TraceIds.of(request));
    }

    @PostMapping("/acc/captcha/verify")
    public Envelope<CaptchaVerifyView> verify(@RequestBody CaptchaVerifyBody body, HttpServletRequest request) {
        if (body.captchaId() == null || body.captchaId().isBlank()) {
            throw new AccBusinessException(1001, "captchaId 缺失");
        }
        CaptchaVerificationResult result = captchaPort.verify(body.captchaId(), body.offsetX(), body.code());
        return Envelope.ok(CaptchaVerifyView.of(result), TraceIds.of(request));
    }

    /**
     * 人机验证测试模式专用：按挑战读取正确答案（spec `acc-session`「人机验证测试可见性的受控开关」，design D1）。
     *
     * <p>仅在 {@code acc.captcha.test-mode=true} 时返回答案；关闭（以及挑战未知/已过期）时按既有
     * 「对象不存在」错误码 3006 返回 <b>HTTP 404</b>（响应体是统一错误 Envelope，不含任何答案字段），
     * 表现得像该入口不存在——**不使用 403**，避免以「存在但被拒」暴露入口。
     * 该端点属测试设施，**不写入 {@code services/acc/docs/openapi.yaml}**，只登记在服务 README 与压测手册。</p>
     */
    @GetMapping("/acc/captcha/test-answer")
    public Envelope<CaptchaTestAnswerView> testAnswer(@RequestParam(required = false) String captchaId,
                                                      HttpServletRequest request) {
        CaptchaAnswer answer = captchaPort.testAnswer(captchaId);
        if (answer == null) {
            // 关闭态与「挑战不存在/已过期」同口径：3006 → 404（GlobalExceptionHandler 既有映射），不暴露入口存在性
            throw new AccBusinessException(3006, "挑战答案不可用");
        }
        return Envelope.ok(CaptchaTestAnswerView.of(captchaId, answer), TraceIds.of(request));
    }

    /** 非法/未知类型 → 1003（不得让 {@code valueOf} 的 IllegalArgumentException 漏成 1002）。 */
    private static CaptchaType resolveType(String type) {
        if (type == null || type.isBlank()) {
            return CaptchaType.SLIDER;
        }
        try {
            return CaptchaType.valueOf(type);
        } catch (IllegalArgumentException e) {
            throw new AccBusinessException(1003, "验证类型非法（仅 SLIDER/IMAGE）");
        }
    }

    /**
     * openapi CaptchaChallenge（不含 answer）：按 type 下发真实图片，另一类型的图片字段缺省不序列化。
     * IMAGE → {@code image}；SLIDER → {@code backgroundImage} + {@code sliderImage}。
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record CaptchaChallengeView(String captchaId, String type, String expireAt,
                                       String image, String backgroundImage, String sliderImage) {

        public static CaptchaChallengeView of(CaptchaChallenge challenge, CaptchaType type,
                                              Instant expireAt) {
            return new CaptchaChallengeView(challenge.captchaId(), type.name(), expireAt.toString(),
                    challenge.image(), challenge.backgroundImage(), challenge.sliderImage());
        }
    }

    /** openapi CaptchaVerifyResult。 */
    public record CaptchaVerifyView(boolean success, String verifyToken) {

        public static CaptchaVerifyView of(CaptchaVerificationResult result) {
            return new CaptchaVerifyView(result.success(), result.verifyToken());
        }
    }

    /** openapi CaptchaVerifyRequest。 */
    public record CaptchaVerifyBody(String captchaId, Integer offsetX, String code) {
    }

    /**
     * 测试模式读答案响应（**不是** openapi 契约，故不与 {@code CaptchaChallenge} 同形）：
     * {@code answer} 为字符串——滑块为偏移量、图形验证码为字符码，{@code type} 决定回填
     * {@code /acc/captcha/verify} 的 {@code offsetX} 还是 {@code code}。
     */
    public record CaptchaTestAnswerView(String captchaId, String type, String answer) {

        public static CaptchaTestAnswerView of(String captchaId, CaptchaAnswer answer) {
            return new CaptchaTestAnswerView(captchaId, answer.type(), answer.answer());
        }
    }
}
