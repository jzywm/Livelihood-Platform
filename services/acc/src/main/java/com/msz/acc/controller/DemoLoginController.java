package com.msz.acc.controller;

import com.msz.acc.application.DemoLoginFlow;
import com.msz.acc.application.SessionFlow;
import com.msz.acc.controller.support.SessionViewAssembler;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.acc.pojo.vo.SessionView;
import com.msz.common.api.Envelope;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 演示登录入口（PRD 34 R1，{@code POST /acc/auth/demo-login}）。
 *
 * <p>仅当 {@code acc.demo-login.enabled=true} 时可用；关闭时由 {@link DemoLoginFlow} 抛
 * 3006（映射 404），与「入口不存在」同口径。成功响应的短 token 在响应体、长 token 仅经
 * {@code Set-Cookie} 下发（与正常登录完全一致，复用既有会话族与吊销链路）。</p>
 *
 * <p>该端点不写入对外契约（演示专用），代码中不出现任何演示口令字面值。</p>
 */
@RestController
public class DemoLoginController {

    private final DemoLoginFlow demoLoginFlow;
    private final SessionCookie sessionCookie;
    private final SessionViewAssembler viewAssembler;

    public DemoLoginController(DemoLoginFlow demoLoginFlow, SessionCookie sessionCookie,
                               SessionViewAssembler viewAssembler) {
        this.demoLoginFlow = demoLoginFlow;
        this.sessionCookie = sessionCookie;
        this.viewAssembler = viewAssembler;
    }

    @PostMapping("/acc/auth/demo-login")
    public Envelope<SessionView> demoLogin(@RequestBody(required = false) DemoLoginBody body,
                                           HttpServletRequest request, HttpServletResponse response) {
        String mobile = body == null ? null : body.mobile();
        String code = body == null ? null : body.code();
        SessionFlow.LoginOutcome outcome = demoLoginFlow.login(mobile, code, sourceOf(request));
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie.setCookieValue(outcome.refreshToken()));
        return Envelope.ok(viewAssembler.toView(outcome), TraceIds.of(request));
    }

    /**
     * 审计来源：优先取 {@code X-Forwarded-For} 首段，否则 remoteAddr（仅供审计，不参与鉴权）。
     * 去 CR/LF 与截断在 {@link DemoLoginFlow} 统一处理。
     */
    private static String sourceOf(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }

    /** 请求体：{mobile, code}（演示专用，不加入对外 openapi 契约）。 */
    public record DemoLoginBody(String mobile, String code) {
    }
}
