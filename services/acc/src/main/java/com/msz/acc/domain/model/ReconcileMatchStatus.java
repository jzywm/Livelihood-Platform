package com.msz.acc.domain.model;

/**
 * 单笔流水与通道账单的匹配状态（openapi {@code FundsAuditFlow.reconcileStatus} 的内联枚举）：
 * 契约未给出命名 schema，本枚举以该字段为唯一落点。
 *
 * <p><b>与 {@link ReconcileStatus} 不同</b>：后者是「对账任务」的状态（RUNNING/DONE/DIFF），
 * 本枚举是「单笔流水」的匹配结论，二者不可互换。</p>
 */
public enum ReconcileMatchStatus {
    PENDING,
    RECONCILED,
    DIFF
}
