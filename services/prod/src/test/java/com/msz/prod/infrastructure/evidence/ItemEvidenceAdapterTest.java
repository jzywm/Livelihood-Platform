package com.msz.prod.infrastructure.evidence;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.evidence.HashChainEntry;
import com.msz.common.evidence.HashChainService;
import com.msz.prod.application.port.ItemEvidencePort;
import com.msz.prod.support.FakeEvidenceTailStore;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link ItemEvidenceAdapter} 的接线测试：证明「应用层端口 → 组 2 留痕实现」的映射没有丢字段，
 * 且链尾按 {@code itemId} 推进（首行接 {@code genesisHash}）。
 */
class ItemEvidenceAdapterTest {

    private static final long TAIL_TTL_SECONDS = 15_552_000L;

    @Test
    @DisplayName("端口记录按六字段冻结顺序进入哈希链，并推进链尾")
    void portRecordIsMappedIntoTheFrozenRowData() {
        HashChainService chain = new HashChainService();
        FakeEvidenceTailStore tailStore = new FakeEvidenceTailStore(chain.genesisHash());
        ItemEvidenceRecorder recorder = new ItemEvidenceRecorder(chain, tailStore, TAIL_TTL_SECONDS);
        ItemEvidenceAdapter adapter = new ItemEvidenceAdapter(recorder);

        Instant occurredAt = Instant.parse("2026-09-01T12:00:00Z");
        ItemEvidencePort.EvidenceRecord record = new ItemEvidencePort.EvidenceRecord(
                "item_9001", "LISTED", occurredAt, "审****03", null, null);

        HashChainEntry entry = adapter.append(record, occurredAt);

        assertThat(entry.flowId()).isEqualTo("item_9001");
        assertThat(tailStore.expectedTails()).containsExactly(chain.genesisHash());
        assertThat(tailStore.lastTtlSeconds()).isEqualTo(TAIL_TTL_SECONDS);
        assertThat(tailStore.read("item_9001")).isEqualTo(entry.hash());

        String expectedRowData = "item_9001|LISTED|2026-09-01T12:00:00Z|审****03||";
        assertThat(entry.rowData()).isEqualTo(expectedRowData);
        assertThat(entry.hash())
                .isEqualTo(chain.compute(chain.genesisHash(), expectedRowData, occurredAt));
    }

    @Test
    @DisplayName("同一商品第二次迁移接上一条链尾")
    void secondAppendChainsOnThePreviousTail() {
        HashChainService chain = new HashChainService();
        FakeEvidenceTailStore tailStore = new FakeEvidenceTailStore(chain.genesisHash());
        ItemEvidenceAdapter adapter =
                new ItemEvidenceAdapter(new ItemEvidenceRecorder(chain, tailStore, TAIL_TTL_SECONDS));

        Instant first = Instant.parse("2026-09-01T12:00:00Z");
        HashChainEntry listed = adapter.append(new ItemEvidencePort.EvidenceRecord(
                "item_9001", "LISTED", first, "审****03", null, null), first);
        Instant second = Instant.parse("2026-09-05T10:00:00Z");
        HashChainEntry delisted = adapter.append(new ItemEvidencePort.EvidenceRecord(
                "item_9001", "DELISTED", first, "审****03", second, "供应商主动下架"), second);

        assertThat(tailStore.expectedTails())
                .containsExactly(chain.genesisHash(), listed.hash());
        assertThat(delisted.hash()).isEqualTo(tailStore.read("item_9001"));
    }
}