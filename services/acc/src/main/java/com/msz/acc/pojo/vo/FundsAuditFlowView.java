package com.msz.acc.pojo.vo;

import com.msz.acc.application.FundsAuditService;
import com.msz.acc.pojo.entity.WalletFlow;

import java.time.Instant;

/**
 * 监管资金审计流水视图（openapi FundsAuditFlow schema = WalletFlow + payerId/payeeId/merchantName/reconcileStatus）。
 */
public record FundsAuditFlowView(String flowId, String type, String direction, String amount, String status,
                                 String channelOrderNo, String bizType, String hash, Instant occurredAt,
                                 String payerId, String payeeId, String merchantName, String reconcileStatus) {

    /**
     * 应用结果 → 视图（openapi FundsAuditFlow；映射规则见 pojo.md §4「应用结果 → 视图」）。
     *
     * <p>口径与原控制器逐字段构造逐字一致：`flowId` 恒拼 `flw_` 前缀、`payeeId` 恒拼 `acc_` 前缀；
     * `payerId` / `merchantName` 是契约占位字段，**恒为 {@code null}**（不得填真实值）；
     * `reconcileStatus` 按方案 A 保持 {@code String}，不枚举化。</p>
     */
    public static FundsAuditFlowView of(FundsAuditService.AuditItem item) {
        WalletFlow flow = item.flow();
        return new FundsAuditFlowView(
                "flw_" + flow.getFlowId(), flow.getType(), flow.getDirection(),
                flow.getAmount(), flow.getStatus(), flow.getChannelOrderNo(),
                flow.getBizType(), flow.getHash(), flow.getOccurredAt(),
                null, "acc_" + flow.getAccountId(), null, item.reconcileStatus());
    }
}
