package com.msz.acc.pojo.vo;

import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.domain.service.MaskingPolicy;

import java.time.Instant;

/**
 * openapi Account。账户视图（/acc/me 与 internal getAccount 共用）：敏感字段脱敏输出。
 */
public record AccountView(String accountId, String role, String realNameStatus, String walletStatus,
                          String mobile, String realName, Instant createdAt) {

    /** 账户 ID 前缀，与 {@code /acc/me} 的 {@code acc_<account_id>} 口径一致。 */
    private static final String ACCOUNT_ID_PREFIX = "acc_";

    /**
     * 账户实体 → 视图：字段顺序固定为
     * {@code accountId(acc_ 前缀), role, realNameStatus, walletStatus,
     * mobile(脱敏), realName(脱敏), createdAt}。
     *
     * <p>{@link AccountEntity#getAccountId()} 为 {@code long}，实恒有值，故恒拼 {@code acc_} 前缀；
     * {@code mobile} / {@code realName} 为 L1 敏感字段，统一经 {@link MaskingPolicy} 脱敏。</p>
     */
    public static AccountView of(AccountEntity account, MaskingPolicy maskingPolicy) {
        return new AccountView(
                ACCOUNT_ID_PREFIX + account.getAccountId(),
                account.getRole(),
                account.getRealNameStatus(),
                account.getWalletStatus(),
                maskingPolicy.maskMobile(account.getMobile()),
                maskingPolicy.maskName(account.getRealName()),
                account.getCreatedAt());
    }
}
