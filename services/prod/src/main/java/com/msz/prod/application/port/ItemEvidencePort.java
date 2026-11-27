package com.msz.prod.application.port;

import com.msz.common.evidence.HashChainEntry;
import java.time.Instant;

/**
 * 存证留痕端口（design D5）：把「审核通过 / 审核驳回 / 主动下架」的迁移结果追加到
 * 按 {@code itemId} 分链的哈希链上，是本服务留痕写入口的<b>应用层唯一可见形态</b>。
 *
 * <p><b>为什么需要端口</b>：留痕实现 {@code infrastructure/evidence/ItemEvidenceRecorder}
 * 依赖 Redis 链尾与公共层哈希链，属于基础设施；而 {@code application} 不得 import
 * {@code infrastructure}（07 号 G-05）。端口放在应用层，实现留在基础设施层，用例只依赖本接口。</p>
 *
 * <p><b>调用契约</b>：本方法必须与业务行写入处于同一临界区——先写业务行（未提交）→ 追加留痕 →
 * 提交；留痕抛异常即不提交（业务行回滚），不允许「有行无痕」。</p>
 *
 * <p><b>{@code FORCE_DELISTED} 无触发点</b>：本端口不区分状态，是否允许某个状态进入留痕由
 * {@code domain/ItemStatusMachine} 决定；该状态当前没有迁移入边，故不会被追加（task 7.6）。</p>
 */
public interface ItemEvidencePort {

    /**
     * 追加一条留痕并推进链尾。
     *
     * @param record     迁移后的六个留痕字段快照（字段顺序上线后冻结）
     * @param occurredAt 本次迁移时间（UTC）
     * @return 写入的链节点（含 {@code hash}）
     */
    HashChainEntry append(EvidenceRecord record, Instant occurredAt);

    /**
     * 一次状态迁移后的留痕快照（与 {@code ItemEvidenceRow} 六字段一一对应）。
     *
     * @param itemId       商品号（链条键）
     * @param status       迁移后的 {@code item.status} 字面量
     * @param reviewedAt   审核时间（未审核为空）
     * @param reviewedBy   审核人（脱敏后的标识）
     * @param delistedAt   下架时间（未下架为空）
     * @param delistReason 下架/驳回理由（无理由为空）
     */
    record EvidenceRecord(
            String itemId,
            String status,
            Instant reviewedAt,
            String reviewedBy,
            Instant delistedAt,
            String delistReason) {
    }
}