package com.msz.common.evidence;

import java.time.Instant;

/**
 * 存证哈希链节点（公共组件层 evidence 包）。
 *
 * <p>哈希口径：hash = SHA-256(前链 hash + 行数据 + 时间戳)，链式引用前一条记录形成不可篡改流水。
 *
 * @param flowId     被存证记录的标识（由调用方按其业务主键填入）
 * @param rowData    参与哈希的行数据摘要（由调用方按自身业务字段拼接，公共层不感知字段语义）
 * @param occurredAt 记录发生时间（UTC）
 * @param hash       本行存证哈希
 */
public record HashChainEntry(String flowId, String rowData, Instant occurredAt, String hash) {
}
