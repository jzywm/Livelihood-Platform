package com.msz.prod.domain;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;

/**
 * 审核动作（契约 {@code ReviewAction}：{@code APPROVE} / {@code REJECT}，D1 = A1 双动作）。
 *
 * <p>动作用于推导目标状态：通过 → {@link ItemStatus#LISTED}，驳回 → {@link ItemStatus#DRAFT}
 * （退回草稿、可修改后重新提交，<b>不新增第六个终态枚举值</b>）。是否允许该迁移由
 * {@link ItemStatusMachine} 判定，本枚举只做「动作 → 目标状态」的静态映射。</p>
 */
public enum ReviewAction {

    /** 审核通过：{@code REVIEWING → LISTED}。 */
    APPROVE(ItemStatus.LISTED),

    /** 审核驳回：{@code REVIEWING → DRAFT}，理由复用 {@code delist_reason} 列。 */
    REJECT(ItemStatus.DRAFT);

    private final ItemStatus target;

    ReviewAction(ItemStatus target) {
        this.target = target;
    }

    /** 该动作的迁移目标状态。 */
    public ItemStatus target() {
        return target;
    }

    /**
     * 解析请求体 {@code action}（大小写敏感，与契约枚举逐字一致）。
     *
     * @param raw 请求体字面量
     * @return 对应动作
     * @throws ProdBusinessException {@code 1002}：缺失、空白或枚举之外的取值
     */
    public static ReviewAction parse(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "缺少审核动作 action（APPROVE / REJECT）");
        }
        try {
            return ReviewAction.valueOf(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "审核动作非法：" + raw + "（只允许 APPROVE / REJECT）");
        }
    }
}