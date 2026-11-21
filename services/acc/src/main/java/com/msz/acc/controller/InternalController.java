package com.msz.acc.controller;

import com.msz.acc.pojo.dto.RecordFlowRequest;
import com.msz.acc.application.RecordFlowService;
import com.msz.acc.config.AccProperties;
import com.msz.acc.pojo.vo.AccountView;
import com.msz.acc.pojo.vo.RealnameStatusView;
import com.msz.acc.pojo.vo.WalletFlowView;
import com.msz.acc.controller.support.ControllerSupport;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.WalletFlow;
import com.msz.acc.domain.service.MaskingPolicy;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.acc.repository.AccountMapper;
import com.msz.common.api.Envelope;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * 服务端间 internal 接口（/acc/internal/**）：统一 X-Internal-Token 鉴权（不匹配 → 403），
 * 网关不暴露。getRealname/getAccount（脱敏）+ recordFlow（幂等按 channelOrderNo）。
 */
@RestController
@RequestMapping("/acc/internal")
public class InternalController {

    private final AccountMapper accountMapper;
    private final RecordFlowService recordFlowService;
    private final MaskingPolicy maskingPolicy;
    private final AccProperties properties;

    public InternalController(AccountMapper accountMapper, RecordFlowService recordFlowService,
                              MaskingPolicy maskingPolicy, AccProperties properties) {
        this.accountMapper = accountMapper;
        this.recordFlowService = recordFlowService;
        this.maskingPolicy = maskingPolicy;
        this.properties = properties;
    }

    @GetMapping("/realname/{accountId}")
    public Envelope<RealnameStatusView> getRealname(@PathVariable long accountId, HttpServletRequest request) {
        ControllerSupport.requireInternalToken(request, properties.getInternalToken());
        AccountEntity account = requireAccount(accountId);
        RealnameStatusView data = RealnameStatusView.of(account, maskingPolicy);
        return Envelope.ok(data, TraceIds.of(request));
    }

    @GetMapping("/account/{accountId}")
    public Envelope<AccountView> getAccount(@PathVariable long accountId, HttpServletRequest request) {
        ControllerSupport.requireInternalToken(request, properties.getInternalToken());
        AccountEntity account = requireAccount(accountId);
        AccountView data = AccountView.of(account, maskingPolicy);
        return Envelope.ok(data, TraceIds.of(request));
    }

    @PostMapping("/wallet/flows")
    public Envelope<WalletFlowView> recordFlow(@RequestBody RecordFlowBody body, HttpServletRequest request) {
        ControllerSupport.requireInternalToken(request, properties.getInternalToken());
        if (body.accountId() == null) {
            throw new AccBusinessException(1001, "accountId 缺失");
        }
        ControllerSupport.requireFlowType(body.type());
        ControllerSupport.requireDirection(body.direction());
        if (body.occurredAt() == null) {
            throw new AccBusinessException(1001, "occurredAt 缺失");
        }
        WalletFlow flow = recordFlowService.recordFlow(new RecordFlowRequest(
                body.accountId(), body.type(), body.direction(), body.amount(),
                body.channelOrderNo(), body.bizType(), body.occurredAt()));
        return Envelope.ok(WalletFlowView.of(flow), TraceIds.of(request));
    }

    private AccountEntity requireAccount(long accountId) {
        AccountEntity account = accountMapper.selectById(accountId);
        if (account == null) {
            throw new AccBusinessException(3006, "账户不存在");
        }
        return account;
    }

    /**
     * 无契约：internal 记账请求（{@code RecordFlowRequest}，幂等按 channelOrderNo）。
     * 契约 x-external-interfaces 未收录 POST /acc/internal/wallet/flows，补契约另立变更。
     */
    public record RecordFlowBody(Long accountId, String type, String direction, String amount,
                                 String channelOrderNo, String bizType, Instant occurredAt) {
    }
}
