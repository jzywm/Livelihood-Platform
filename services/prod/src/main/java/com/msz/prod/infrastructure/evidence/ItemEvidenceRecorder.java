package com.msz.prod.infrastructure.evidence;

import com.msz.common.evidence.ChainVerificationException;
import com.msz.common.evidence.HashChainEntry;
import com.msz.common.evidence.HashChainService;

import java.time.Instant;
import java.util.List;
import java.util.Objects;

/**
 * 存证适配器（design §2.4 / 变更设计 D5）：把 {@link HashChainService} 接上「按 {@code itemId} 分链 +
 * Redis 链尾」的落点，是本服务唯一的留痕写入口。
 *
 * <p><b>写路径（审核通过 / 审核驳回 / 主动下架三处调用）</b>：
 * {@code 读链尾 → prevHash = 链尾（缺失则 genesisHash()）→ hash = HashChainService.compute(prev, rowData, occurredAt)
 * → 原子推进链尾 → 返回 entry}。调用方 MUST 把它与业务行写入放在同一事务临界区：任何一步失败即异常上抛，
 * 业务行随之回滚（不留「有行无痕」或「有痕无行」）。</p>
 *
 * <p><b>读路径（巡检 / 出证重算）</b>：{@link #verify(String, List)} 先按导出链逐行重算
 * （透传 {@link HashChainService#verify(List)}，篡改任一行即抛 {@link ChainVerificationException}，
 * 其 {@code index()} 为 0 起），再校验导出链末行与当前链尾一致。</p>
 *
 * <p>本类**不**实现 {@code application/port} 端口：端口属应用层契约，由消费方用例所在任务定义后
 * 本类改为实现该端口（当前方法集即端口应声明的能力）。</p>
 */
public final class ItemEvidenceRecorder {

    private final HashChainService chain;
    private final EvidenceTailStore tailStore;
    private final long tailTtlSeconds;

    /**
     * @param chain          公共层哈希链（纯 JDK，SHA-256）
     * @param tailStore      链尾存储（生产为 {@link RedisEvidenceTailStore}）
     * @param tailTtlSeconds 链尾键 TTL（秒，必须为正；由 {@code ProdProperties} 绑定）
     */
    public ItemEvidenceRecorder(HashChainService chain, EvidenceTailStore tailStore, long tailTtlSeconds) {
        this.chain = Objects.requireNonNull(chain, "chain");
        this.tailStore = Objects.requireNonNull(tailStore, "tailStore");
        if (tailTtlSeconds <= 0) {
            throw new IllegalArgumentException("存证链尾 TTL 必须为正数: " + tailTtlSeconds);
        }
        this.tailTtlSeconds = tailTtlSeconds;
    }

    /** 链的起点（首行 prevHash 的基准），供用例写审计日志时标注。 */
    public String genesisHash() {
        return chain.genesisHash();
    }

    /**
     * 追加一条留痕并推进链尾。
     *
     * @param row        迁移后的六个留痕字段快照（{@link ItemEvidenceRow#rowData()} 即参与哈希的行数据）
     * @param occurredAt 本次迁移时间（UTC）
     * @return 写入的链节点（含 {@code hash}，调用方随结构化审计日志落 WORM 介质）
     * @throws EvidenceChainException 链尾被并发改写或写入失败（调用方必须回滚业务行）
     */
    public HashChainEntry append(ItemEvidenceRow row, Instant occurredAt) {
        Objects.requireNonNull(row, "row");
        Objects.requireNonNull(occurredAt, "occurredAt");
        String itemId = row.itemId();
        if (itemId == null || itemId.isBlank()) {
            throw new IllegalArgumentException("存证行缺少 itemId：一商品一条链，商品号是链条键");
        }
        String tail = tailStore.read(itemId);
        String prevHash = tail == null ? chain.genesisHash() : tail;
        String rowData = row.rowData();
        String hash = chain.compute(prevHash, rowData, occurredAt);
        if (!tailStore.append(itemId, prevHash, hash, tailTtlSeconds)) {
            throw new EvidenceChainException(
                    "存证链尾推进失败（并发改写或 Redis 写入异常），本次迁移须回滚重试: itemId=" + itemId);
        }
        return new HashChainEntry(itemId, rowData, occurredAt, hash);
    }

    /**
     * 重算校验：导出的留痕链必须自身可重算，且末行等于当前链尾（链尾已过期时只校验导出链本身）。
     *
     * @param itemId  商品号
     * @param entries 按时间顺序导出的链节点
     * @throws ChainVerificationException 任一行被篡改，或末行与链尾不一致（{@code index()} 0 起）
     */
    public void verify(String itemId, List<HashChainEntry> entries) {
        Objects.requireNonNull(itemId, "itemId");
        Objects.requireNonNull(entries, "entries");
        chain.verify(entries);
        String tail = tailStore.read(itemId);
        if (tail == null) {
            return;
        }
        if (entries.isEmpty()) {
            throw new ChainVerificationException(0, "链尾存在但导出链为空: " + itemId);
        }
        String lastHash = entries.get(entries.size() - 1).hash();
        if (!lastHash.equals(tail)) {
            throw new ChainVerificationException(entries.size() - 1,
                    "导出链末行与链尾不一致（链尾被改写或漏导）: " + itemId);
        }
    }
}