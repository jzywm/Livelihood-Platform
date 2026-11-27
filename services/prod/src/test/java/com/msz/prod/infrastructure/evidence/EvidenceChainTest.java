package com.msz.prod.infrastructure.evidence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.evidence.ChainVerificationException;
import com.msz.common.evidence.HashChainEntry;
import com.msz.common.evidence.HashChainService;
import com.msz.prod.support.FakeEvidenceTailStore;
import com.msz.prod.support.FakeStringRedisOps;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

/**
 * 存证链单测（test-plan {@code UT-E07}）：{@code genesisHash()} 起链、{@code compute} 重算、
 * 篡改任一字段断链；链尾键 {@code prod:evidence:tail:{itemId}} 与行数据口径
 * {@code item_id|status|reviewed_at|reviewed_by|delisted_at|delist_reason} 一并钉死。
 *
 * <p>不依赖真实 Redis：链尾用 {@link FakeEvidenceTailStore}，Redis 适配用
 * {@link FakeStringRedisOps}（其 {@code eval} 实现比较并写语义）。</p>
 */
class EvidenceChainTest {

    private static final long TAIL_TTL_SECONDS = 15_552_000L;
    private static final Instant APPROVED_AT = Instant.parse("2026-11-20T02:00:00Z");
    private static final Instant DELISTED_AT = Instant.parse("2026-11-21T09:30:00Z");

    private final HashChainService chain = new HashChainService();
    private final FakeEvidenceTailStore tailStore = new FakeEvidenceTailStore(chain.genesisHash());
    private final ItemEvidenceRecorder recorder = new ItemEvidenceRecorder(chain, tailStore, TAIL_TTL_SECONDS);

    // ── 起链 ────────────────────────────────────────────────────────────────

    @Test
    void firstRowStartsFromGenesisHash() {
        ItemEvidenceRow row = new ItemEvidenceRow("item_1", "LISTED", APPROVED_AT, "sup_1", null, null);

        HashChainEntry entry = recorder.append(row, APPROVED_AT);

        assertThat(entry.flowId()).isEqualTo("item_1");
        assertThat(entry.occurredAt()).isEqualTo(APPROVED_AT);
        assertThat(entry.rowData()).isEqualTo("item_1|LISTED|2026-11-20T02:00:00Z|sup_1||");
        assertThat(tailStore.expectedTails()).containsExactly(chain.genesisHash());
        assertThat(entry.hash()).isEqualTo(chain.compute(chain.genesisHash(), entry.rowData(), APPROVED_AT));
        assertThat(tailStore.read("item_1")).isEqualTo(entry.hash());
        assertThat(tailStore.lastTtlSeconds()).isEqualTo(TAIL_TTL_SECONDS);
    }

    @Test
    void rowDataNormalizesNullsAndKeepsTheFrozenFieldOrder() {
        ItemEvidenceRow row = new ItemEvidenceRow("item_2", "DELISTED", null, null, DELISTED_AT, "报告过期");

        assertThat(row.rowData()).isEqualTo("item_2|DELISTED|||2026-11-21T09:30:00Z|报告过期");
        assertThat(row.rowData().split("\\|", -1)).hasSize(6);
        assertThat(new ItemEvidenceRow("item_2", null, null, null, null, null).rowData())
                .isEqualTo("item_2|||||");
    }

    // ── 重算 ────────────────────────────────────────────────────────────────

    @Test
    void subsequentRowsChainToThePreviousTailAndVerificationPasses() {
        HashChainEntry first = recorder.append(
                new ItemEvidenceRow("item_3", "LISTED", APPROVED_AT, "sup_1", null, null), APPROVED_AT);
        HashChainEntry second = recorder.append(
                new ItemEvidenceRow("item_3", "DELISTED", APPROVED_AT, "sup_1", DELISTED_AT, "主动下架"), DELISTED_AT);

        assertThat(tailStore.expectedTails()).containsExactly(chain.genesisHash(), first.hash());
        assertThat(second.hash()).isEqualTo(chain.compute(first.hash(), second.rowData(), DELISTED_AT));
        assertThat(tailStore.read("item_3")).isEqualTo(second.hash());

        recorder.verify("item_3", List.of(first, second));
    }

    @Test
    void tailMismatchIsDetectedDuringVerification() {
        HashChainEntry first = recorder.append(
                new ItemEvidenceRow("item_6", "LISTED", APPROVED_AT, "sup_1", null, null), APPROVED_AT);
        HashChainEntry second = recorder.append(
                new ItemEvidenceRow("item_6", "DELISTED", APPROVED_AT, "sup_1", DELISTED_AT, "主动下架"), DELISTED_AT);
        tailStore.forceValue("item_6", "tail-rewritten-by-someone");

        ChainVerificationException failure = catchThrowableOfType(
                () -> recorder.verify("item_6", List.of(first, second)), ChainVerificationException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.index()).isEqualTo(1);
    }

    // ── 篡改断链 ───────────────────────────────────────────────────────────

    @Test
    void tamperingAnyFieldBreaksTheChain() {
        HashChainEntry first = recorder.append(
                new ItemEvidenceRow("item_4", "LISTED", APPROVED_AT, "sup_1", null, null), APPROVED_AT);
        HashChainEntry second = recorder.append(
                new ItemEvidenceRow("item_4", "DELISTED", APPROVED_AT, "sup_1", DELISTED_AT, "主动下架"), DELISTED_AT);
        HashChainEntry third = recorder.append(
                new ItemEvidenceRow("item_4", "LISTED", DELISTED_AT, "sup_1", null, null), DELISTED_AT);

        recorder.verify("item_4", List.of(first, second, third));

        ChainVerificationException rowOneTampered = catchThrowableOfType(
                () -> recorder.verify("item_4", List.of(first,
                        new HashChainEntry(second.flowId(), second.rowData().replace("sup_1", "sup_9"),
                                second.occurredAt(), second.hash()),
                        third)),
                ChainVerificationException.class);
        assertThat(rowOneTampered).isNotNull();
        assertThat(rowOneTampered.index()).isEqualTo(1);

        ChainVerificationException firstRowTampered = catchThrowableOfType(
                () -> recorder.verify("item_4", List.of(
                        new HashChainEntry(first.flowId(), first.rowData(), first.occurredAt().plusSeconds(1),
                                first.hash()),
                        second, third)),
                ChainVerificationException.class);
        assertThat(firstRowTampered).isNotNull();
        assertThat(firstRowTampered.index()).isZero();

        ChainVerificationException statusTampered = catchThrowableOfType(
                () -> recorder.verify("item_4", List.of(first, second,
                        new HashChainEntry(third.flowId(), third.rowData().replace("LISTED", "DELISTED"),
                                third.occurredAt(), third.hash()))),
                ChainVerificationException.class);
        assertThat(statusTampered).isNotNull();
        assertThat(statusTampered.index()).isEqualTo(2);
    }

    @Test
    void staleTailFailsTheAppendSoTheBusinessRowRollsBack() {
        HashChainEntry first = recorder.append(
                new ItemEvidenceRow("item_5", "LISTED", APPROVED_AT, "sup_1", null, null), APPROVED_AT);
        // 读到旧链尾之后、写回之前，链尾被别人推进：本次比较并写必须失败（业务行随之回滚）
        tailStore.advanceAfterNextRead("item_5", "hash-from-another-writer");

        assertThatThrownBy(() -> recorder.append(
                new ItemEvidenceRow("item_5", "DELISTED", APPROVED_AT, "sup_1", DELISTED_AT, "主动下架"), DELISTED_AT))
                .isInstanceOf(EvidenceChainException.class)
                .hasMessageContaining("item_5");

        assertThat(first.hash()).isNotEqualTo("hash-from-another-writer");
        assertThat(tailStore.read("item_5")).isEqualTo("hash-from-another-writer");
    }

    @Test
    void recorderRejectsMissingItemIdAndNonPositiveTtl() {
        assertThatThrownBy(() -> new ItemEvidenceRecorder(chain, tailStore, 0L))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> recorder.append(
                new ItemEvidenceRow("  ", "LISTED", null, null, null, null), APPROVED_AT))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ── Redis 链尾适配 ─────────────────────────────────────────────────────

    @Test
    void redisTailStoreUsesTheDesignKeyAndCompareAndSetScript() {
        FakeStringRedisOps redis = new FakeStringRedisOps();
        RedisEvidenceTailStore store = new RedisEvidenceTailStore(redis, chain.genesisHash());

        assertThat(store.read("item_7")).isNull();
        assertThat(store.append("item_7", chain.genesisHash(), "hash-a", 600L)).isTrue();

        assertThat(redis.evalCalls()).hasSize(1);
        assertThat(redis.evalCalls().get(0).keys()).containsExactly("prod:evidence:tail:item_7");
        assertThat(redis.evalCalls().get(0).args())
                .containsExactly(chain.genesisHash(), "hash-a", "600", chain.genesisHash());
        assertThat(RedisEvidenceTailStore.APPEND_SCRIPT)
                .contains("redis.call('GET', KEYS[1])")
                .contains("redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])");
        assertThat(store.read("item_7")).isEqualTo("hash-a");
        assertThat(redis.ttlOf(RedisEvidenceTailStore.KEY_PREFIX + "item_7")).isEqualTo(600L);

        assertThat(store.append("item_7", "hash-b", "hash-c", 600L)).isFalse();
        assertThat(store.read("item_7")).isEqualTo("hash-a");

        assertThat(store.append("item_8", "hash-x", "hash-y", 600L)).isFalse();
        assertThat(store.read("item_8")).isNull();
    }
}