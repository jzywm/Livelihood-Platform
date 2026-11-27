package com.msz.prod.support;

import com.msz.common.evidence.HashChainEntry;
import com.msz.prod.application.port.ItemEvidencePort;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

/**
 * {@link ItemEvidencePort} 的测试替身：记录每次追加的六字段快照与迁移时间，
 * 供「审核通过/驳回/下架各留痕 1 条」与「字段顺序/内容正确」断言；不连 Redis。
 *
 * <p>另提供 {@link #failNextAppend()} 模拟链尾推进失败，用于验证「留痕失败阻断业务行提交」。</p>
 */
public final class FakeEvidencePort implements ItemEvidencePort {

    private final List<Recorded> records = new ArrayList<>();

    private boolean failNext;

    @Override
    public synchronized HashChainEntry append(EvidenceRecord record, Instant occurredAt) {
        if (failNext) {
            failNext = false;
            throw new IllegalStateException("模拟存证链尾推进失败");
        }
        records.add(new Recorded(record, occurredAt));
        return new HashChainEntry(record.itemId(), rowData(record), occurredAt,
                "fake-hash-" + records.size());
    }

    /** 已追加的留痕条数。 */
    public synchronized int count() {
        return records.size();
    }

    /** 最后一条留痕（无则为 {@code null}）。 */
    public synchronized Recorded last() {
        return records.isEmpty() ? null : records.get(records.size() - 1);
    }

    /** 全部留痕（按追加顺序）。 */
    public synchronized List<Recorded> all() {
        return List.copyOf(records);
    }

    /** 下一次追加模拟失败（一次性）。 */
    public synchronized void failNextAppend() {
        this.failNext = true;
    }

    /** 与 {@code ItemEvidenceRow#rowData()} 同口径的六段拼接（空值归一为空串）。 */
    public static String rowData(EvidenceRecord record) {
        return String.join("|",
                text(record.itemId()),
                text(record.status()),
                instant(record.reviewedAt()),
                text(record.reviewedBy()),
                instant(record.delistedAt()),
                text(record.delistReason()));
    }

    private static String text(String value) {
        return value == null ? "" : value;
    }

    private static String instant(Instant value) {
        return value == null ? "" : DateTimeFormatter.ISO_INSTANT.format(value);
    }

    /** 一条留痕记录。 */
    public record Recorded(EvidenceRecord record, Instant occurredAt) {
    }
}