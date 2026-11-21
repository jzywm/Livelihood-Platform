package com.msz.common.evidence;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 存证哈希链单元测试（公共组件层 evidence 包）：重算一致 + 篡改后校验失败并可定位断链。
 */
class HashChainServiceTest {

    private final HashChainService service = new HashChainService();

    private HashChainEntry entry(String flowId, String rowData, Instant at, String prevHash) {
        return new HashChainEntry(flowId, rowData, at, service.compute(prevHash, rowData, at));
    }

    private List<HashChainEntry> intactChain() {
        Instant t1 = Instant.parse("2026-01-15T10:30:00Z");
        Instant t2 = Instant.parse("2026-01-15T11:00:00Z");
        Instant t3 = Instant.parse("2026-02-03T09:15:00Z");
        List<HashChainEntry> chain = new ArrayList<>();
        HashChainEntry e1 = entry("rec_1", "PAYROLL|IN|3200.00|wx001", t1, service.genesisHash());
        HashChainEntry e2 = entry("rec_2", "REFUND|OUT|12.80|wx002", t2, e1.hash());
        HashChainEntry e3 = entry("rec_3", "SPLIT|IN|880.50|wx003", t3, e2.hash());
        chain.add(e1);
        chain.add(e2);
        chain.add(e3);
        return chain;
    }

    @Test
    @DisplayName("创世哈希确定性（64 位小写 hex）")
    void genesisHashIsDeterministic() {
        String genesis = service.genesisHash();
        assertThat(genesis).matches("[0-9a-f]{64}");
        assertThat(service.genesisHash()).isEqualTo(genesis);
    }

    @Test
    @DisplayName("同输入哈希确定")
    void computeIsDeterministic() {
        Instant at = Instant.parse("2026-01-15T10:30:00Z");
        String h1 = service.compute("prev", "PAYROLL|IN|3200.00", at);
        String h2 = service.compute("prev", "PAYROLL|IN|3200.00", at);
        assertThat(h1).matches("[0-9a-f]{64}");
        assertThat(h2).isEqualTo(h1);
    }

    @Test
    @DisplayName("任一输入变化（前链/行数据/时间戳）哈希必变")
    void computeChangesWithAnyInput() {
        Instant at = Instant.parse("2026-01-15T10:30:00Z");
        String base = service.compute("prev", "PAYROLL|IN|3200.00", at);
        assertThat(service.compute("prev2", "PAYROLL|IN|3200.00", at)).isNotEqualTo(base);
        assertThat(service.compute("prev", "PAYROLL|IN|3200.01", at)).isNotEqualTo(base);
        assertThat(service.compute("prev", "PAYROLL|IN|3200.00", at.plusMillis(1))).isNotEqualTo(base);
    }

    @Test
    @DisplayName("重算一致：完整链按规则独立重算，校验通过")
    void verifyPassesOnIntactChain() {
        assertThatCode(() -> service.verify(intactChain())).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("篡改后校验失败：篡改行数据（金额），定位断链下标 1")
    void verifyDetectsTamperedRowData() {
        List<HashChainEntry> chain = intactChain();
        HashChainEntry e = chain.get(1);
        chain.set(1, new HashChainEntry(e.flowId(), "REFUND|OUT|99.99|wx002", e.occurredAt(), e.hash()));
        assertThatThrownBy(() -> service.verify(chain))
                .isInstanceOfSatisfying(ChainVerificationException.class,
                        ex -> assertThat(ex.index()).isEqualTo(1));
    }

    @Test
    @DisplayName("篡改后校验失败：篡改 hash 字段，定位断链下标 2")
    void verifyDetectsTamperedHash() {
        List<HashChainEntry> chain = intactChain();
        HashChainEntry e = chain.get(2);
        chain.set(2, new HashChainEntry(e.flowId(), e.rowData(), e.occurredAt(), "deadbeef"));
        assertThatThrownBy(() -> service.verify(chain))
                .isInstanceOfSatisfying(ChainVerificationException.class,
                        ex -> assertThat(ex.index()).isEqualTo(2));
    }

    @Test
    @DisplayName("篡改后校验失败：断链（首行 prev 非创世/中途掉链），定位断链下标 0")
    void verifyDetectsBrokenPrevLink() {
        List<HashChainEntry> chain = intactChain();
        HashChainEntry e = chain.get(0);
        chain.set(0, new HashChainEntry(e.flowId(), e.rowData(), e.occurredAt(), "cafebabe"));
        assertThatThrownBy(() -> service.verify(chain))
                .isInstanceOfSatisfying(ChainVerificationException.class,
                        ex -> assertThat(ex.index()).isEqualTo(0));
    }
}
