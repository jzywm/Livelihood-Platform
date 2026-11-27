package com.msz.prod.infrastructure.evidence;

import com.msz.common.evidence.HashChainEntry;
import com.msz.prod.application.port.ItemEvidencePort;
import java.time.Instant;
import java.util.Objects;
import org.springframework.stereotype.Service;

/**
 * {@link ItemEvidencePort} 的基础设施适配（design D5 / G-05）：
 * 把应用层的 {@link ItemEvidencePort.EvidenceRecord} 转成冻结字段顺序的
 * {@link ItemEvidenceRow}，再交给 {@link ItemEvidenceRecorder} 推进链尾。
 *
 * <p><b>落位说明</b>：端口在 {@code application/port}，实现必须留在 {@code infrastructure/evidence}
 * ——否则 {@code application} 就要 import 基础设施（G-05 红）。本类是<b>新增</b>的薄适配，
 * 不改动组 2 的 {@link ItemEvidenceRecorder} / {@link EvidenceTailStore} 与
 * {@code config/ProdConfiguration} 的既有装配；{@code @Service} 由组件扫描自动注册。</p>
 */
@Service
public class ItemEvidenceAdapter implements ItemEvidencePort {

    private final ItemEvidenceRecorder recorder;

    /**
     * @param recorder 组 2 的存证适配器（由 {@code config/ProdConfiguration} 装配）
     */
    public ItemEvidenceAdapter(ItemEvidenceRecorder recorder) {
        this.recorder = Objects.requireNonNull(recorder, "recorder");
    }

    @Override
    public HashChainEntry append(EvidenceRecord record, Instant occurredAt) {
        Objects.requireNonNull(record, "record");
        return recorder.append(new ItemEvidenceRow(
                record.itemId(),
                record.status(),
                record.reviewedAt(),
                record.reviewedBy(),
                record.delistedAt(),
                record.delistReason()), occurredAt);
    }
}