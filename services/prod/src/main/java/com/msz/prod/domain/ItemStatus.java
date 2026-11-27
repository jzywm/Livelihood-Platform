package com.msz.prod.domain;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;

/**
 * {@code item.status} 的五值状态枚举（契约 {@code ItemStatus} / {@code er.md} §6.1 列约束逐字一致）。
 *
 * <p><b>{@code FORCE_DELISTED} 只保留枚举值</b>：平台强制下架入口随 C-12 废弃，本服务
 * <b>没有任何写入该状态的路径</b>；{@link ItemStatusMachine} 的迁移表也不含以它为目标的边。
 * 枚举值保留是为了库表 {@code enum('...','FORCE_DELISTED')} 约束与存量数据可读（task 7.6）。</p>
 *
 * <p>本类不 import {@code pojo}（G-06）；只做字面量与「存量值 → 枚举」的严格解析，
 * 不做迁移判定（迁移归 {@link ItemStatusMachine}）。</p>
 */
public enum ItemStatus {

    /** 草稿：上架受理前的初始态，也是审核驳回的退回态（D1）。 */
    DRAFT,

    /** 待审核：上架受理成功后的状态（契约 {@code ItemSubmitResult.status} 唯一取值）。 */
    REVIEWING,

    /** 已上架：审核通过后进入，可被供应商主动下架。 */
    LISTED,

    /** 已下架：主动下架后的留痕态，可重新上架（{@code DELISTED → LISTED}）。 */
    DELISTED,

    /** 强制下架：只保留枚举值与库表约束，本变更无写入路径（C-12 已废弃）。 */
    FORCE_DELISTED;

    /**
     * 解析库内/契约字面量（大小写敏感，与 DDL {@code ENUM} 逐字一致）。
     *
     * <p>空白或未知取值属于「当前状态不可用于任何迁移」，按业务码 {@code 3007}
     * （状态不允许该操作）拒绝，而不是静默落到某个默认态。</p>
     *
     * @param raw 状态字面量
     * @return 对应枚举
     * @throws ProdBusinessException {@code 3007}：空值或五值之外的取值
     */
    public static ItemStatus parseStored(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED, "商品状态为空，无法执行迁移");
        }
        try {
            return ItemStatus.valueOf(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "未知商品状态：" + raw + "（只允许五值）");
        }
    }
}