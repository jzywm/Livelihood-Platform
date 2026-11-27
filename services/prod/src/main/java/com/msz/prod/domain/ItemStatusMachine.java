package com.msz.prod.domain;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import java.util.Map;
import java.util.Set;

/**
 * 商品状态机（契约 {@code ItemStatus} / {@code er.md} §3 状态约定 / D1 驳回定档）。
 *
 * <p><b>允许的迁移只有五条边</b>（表即规范，不在别处再写一套判断）：</p>
 * <pre>
 *   DRAFT      → REVIEWING        （上架受理）
 *   REVIEWING  → LISTED           （审核通过）
 *   REVIEWING  → DRAFT            （审核驳回，理由复用 delist_reason）
 *   LISTED     → DELISTED         （主动下架）
 *   DELISTED   → LISTED           （重新上架）
 * </pre>
 *
 * <p><b>{@code FORCE_DELISTED} 没有任何入边</b>：它只保留枚举值与库表约束（C-12 已废弃），
 * 本变更不提供进入该状态的迁移，也不提供离开它的迁移（task 7.6 的显式交付）。</p>
 *
 * <p><b>非法或重复迁移一律 {@code 3007}</b>：重复迁移（如 {@code LISTED → LISTED}）也走同一判定，
 * 因为「目标状态等于当前状态」不在允许边集合里。</p>
 *
 * <p>本类不 import {@code pojo}，只吃 {@link ItemStatus} 原始枚举（G-06）。</p>
 */
public final class ItemStatusMachine {

    /** 迁移表：键为源状态，值为唯一允许的目标状态集合（不可变）。 */
    private static final Map<ItemStatus, Set<ItemStatus>> ALLOWED_TARGETS = Map.of(
            ItemStatus.DRAFT, Set.of(ItemStatus.REVIEWING),
            ItemStatus.REVIEWING, Set.of(ItemStatus.LISTED, ItemStatus.DRAFT),
            ItemStatus.LISTED, Set.of(ItemStatus.DELISTED),
            ItemStatus.DELISTED, Set.of(ItemStatus.LISTED),
            ItemStatus.FORCE_DELISTED, Set.of());

    private ItemStatusMachine() {
    }

    /**
     * 源状态的允许目标集合（只读；{@code FORCE_DELISTED} 为空集）。
     *
     * @param from 源状态
     * @return 不可变目标集合
     * @throws ProdBusinessException {@code 3007}：源状态为空
     */
    public static Set<ItemStatus> allowedTargets(ItemStatus from) {
        if (from == null) {
            throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED, "源状态为空，无法执行迁移");
        }
        return ALLOWED_TARGETS.getOrDefault(from, Set.of());
    }

    /** 是否存在 {@code from → to} 的合法迁移（空值一律 {@code false}）。 */
    public static boolean allows(ItemStatus from, ItemStatus to) {
        return from != null && to != null && allowedTargets(from).contains(to);
    }

    /**
     * 校验并返回目标状态。
     *
     * @param from 当前状态
     * @param to   期望迁移到的状态
     * @return {@code to}（校验通过）
     * @throws ProdBusinessException {@code 3007}：非法迁移、重复迁移或任一状态为空
     */
    public static ItemStatus transit(ItemStatus from, ItemStatus to) {
        if (!allows(from, to)) {
            throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "非法商品状态迁移：" + nameOf(from) + " → " + nameOf(to));
        }
        return to;
    }

    /**
     * 库内字面量版迁移校验：先按 {@link ItemStatus#parseStored(String)} 解析（未知源状态即 3007），
     * 再走 {@link #transit(ItemStatus, ItemStatus)}。
     *
     * @param currentStatus 库内当前状态字面量
     * @param targetStatus  目标状态字面量
     * @return 目标状态枚举
     * @throws ProdBusinessException {@code 3007}：源状态非法或迁移不合法
     */
    public static ItemStatus transit(String currentStatus, String targetStatus) {
        return transit(ItemStatus.parseStored(currentStatus), ItemStatus.parseStored(targetStatus));
    }

    private static String nameOf(ItemStatus status) {
        return status == null ? "null" : status.name();
    }
}