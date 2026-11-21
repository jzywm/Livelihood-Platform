package com.msz.acc.pojo.vo;

import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.domain.service.MaskingPolicy;

/**
 * 实名状态视图（openapi RealnameStatusResult）：前端 {@code GET /acc/realname/status}
 * 与 internal {@code GET /acc/internal/realname/{accountId}} 共用同一契约 schema，故收敛到本类型。
 *
 * <p>{@code realName} / {@code idNo} 为 L1 敏感字段，出口统一经 {@link MaskingPolicy} 脱敏。</p>
 */
public record RealnameStatusView(String accountId, String realNameStatus, String realName, String idNo) {

    /** 账户 ID 前缀，与 {@code /acc/me} 的 {@code acc_<account_id>} 口径一致。 */
    private static final String ACCOUNT_ID_PREFIX = "acc_";

    /** 实名记录 → 视图；建户前 {@code accountId} 为空，保持 {@code null} 不拼前缀。 */
    public static RealnameStatusView of(RealnameRecord record, MaskingPolicy maskingPolicy) {
        return new RealnameStatusView(
                record.getAccountId() == null ? null : ACCOUNT_ID_PREFIX + record.getAccountId(),
                record.getStatus(),
                maskingPolicy.maskName(record.getName()),
                maskingPolicy.maskIdNo(record.getIdNo()));
    }

    /**
     * 账户实体 → 视图（internal {@code GET /acc/internal/realname/{accountId}}）。
     *
     * <p>{@link AccountEntity#getAccountId()} 为 {@code long}，实体存在即账户已建，
     * 故<b>恒拼 {@code acc_} 前缀</b>，不得套用 {@link RealnameRecord} 的 {@code null} 分支。</p>
     */
    public static RealnameStatusView of(AccountEntity account, MaskingPolicy maskingPolicy) {
        return new RealnameStatusView(
                ACCOUNT_ID_PREFIX + account.getAccountId(),
                account.getRealNameStatus(),
                maskingPolicy.maskName(account.getRealName()),
                maskingPolicy.maskIdNo(account.getIdNo()));
    }
}
