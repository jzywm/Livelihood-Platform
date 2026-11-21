package com.msz.acc.controller;

import com.msz.acc.application.CloseFlow;
import com.msz.acc.pojo.vo.AccountView;
import com.msz.acc.controller.support.ControllerSupport;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.domain.service.MaskingPolicy;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.auth.AuthContext;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.acc.repository.AccountMapper;
import com.msz.common.api.Envelope;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * 账号与安全接口（openapi /acc/me、/acc/account/close）：当前用户信息（脱敏）+ 注销留痕。
 */
@RestController
public class AccountController {

    private final AccountMapper accountMapper;
    private final CloseFlow closeFlow;
    private final MaskingPolicy maskingPolicy;

    public AccountController(AccountMapper accountMapper, CloseFlow closeFlow, MaskingPolicy maskingPolicy) {
        this.accountMapper = accountMapper;
        this.closeFlow = closeFlow;
        this.maskingPolicy = maskingPolicy;
    }

    @GetMapping("/acc/me")
    public Envelope<AccountView> me(HttpServletRequest request) {
        AuthContext ctx = ControllerSupport.requireAuth(request);
        AccountEntity account = ControllerSupport.requireActiveAccount(accountMapper, ControllerSupport.accountIdOf(ctx));
        if (account == null) {
            throw new AccBusinessException(3006, "账户不存在");
        }
        return Envelope.ok(AccountView.of(account, maskingPolicy), TraceIds.of(request));
    }

    @PostMapping("/acc/account/close")
    public Envelope<CloseView> close(@RequestBody CloseBody body, HttpServletRequest request) {
        AuthContext ctx = ControllerSupport.requireAuth(request);
        long accountId = ControllerSupport.accountIdOf(ctx);
        Instant closedAt = closeFlow.close(accountId, body.reason());
        return Envelope.ok(CloseView.of(accountId, closedAt), TraceIds.of(request));
    }

    /** openapi AccountCloseRequest。 */
    public record CloseBody(String reason) {
    }

    /** 无契约：/acc/account/close 响应 {accountId, closedAt}（契约仅内联响应，无命名 schema）。 */
    public record CloseView(String accountId, String closedAt) {

        private static final String ACCOUNT_ID_PREFIX = "acc_";

        public static CloseView of(long accountId, Instant closedAt) {
            return new CloseView(ACCOUNT_ID_PREFIX + accountId, closedAt.toString());
        }
    }
}
