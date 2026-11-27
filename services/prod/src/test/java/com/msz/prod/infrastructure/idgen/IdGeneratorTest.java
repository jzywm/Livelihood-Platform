package com.msz.prod.infrastructure.idgen;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenException;
import com.msz.common.idgen.SnowflakeIdGenerator;
import com.msz.common.idgen.WorkerIdRegistry;
import com.msz.prod.support.FakeIdGenerator;
import com.msz.prod.support.FakeSegmentSource;
import com.msz.prod.support.FakeStringRedisOps;
import com.msz.prod.support.FakeTimeSource;
import com.msz.prod.support.RecordingIdGenAlert;
import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.4 验收：发号覆盖 test-plan 的 {@code UT-E04} / {@code UT-E05} / {@code UT-E06}。
 *
 * <p>三组断言：</p>
 * <ul>
 *   <li>{@code UT-E04}：雪花 ID 批量唯一 + 趋势递增；时钟回拨 L1（≤W=5s）退避等待后继续发号且不切轨；</li>
 *   <li>{@code UT-E05}：回拨 L2（&gt;W）切号段（{@code mode()=segment}、ID 仍唯一、按 bizTag 领取）
 *       与 L3（号段不可用）拒绝发号 + P0 告警；</li>
 *   <li>{@code UT-E06}：workerId 撞车拒绝发号 + P0；租约 TTL 与续租；顺带钉死
 *       {@code ProdIdGenerator} 的四类前缀与 bizTag 口径（{@code item}/{@code favorite}/{@code inquiry}/{@code seckill}）。</li>
 * </ul>
 *
 * <p><b>不连 Redis、不连 MySQL</b>：Redis 用 {@link FakeStringRedisOps}，号段用
 * {@link FakeSegmentSource}，时钟用 {@link FakeTimeSource}。</p>
 */
class IdGeneratorTest {

    private static final long W = SnowflakeIdGenerator.Config.DEFAULT_CLOCK_ROLLBACK_BUDGET_MS;

    // ── UT-E04 雪花：唯一 + 趋势递增 + L1 回拨 ────────────────────────────────

    @Test
    @DisplayName("UT-E04：批量雪花 ID 无重复且严格递增")
    void utE04SnowflakeIdsAreUniqueAndIncreasing() {
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(
                7L,
                FakeTimeSource.advancing(1_767_225_600_000L, 1L),
                FakeSegmentSource.range(1L, 1L),
                alert,
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());

        int batch = 2_000;
        Set<Long> seen = new HashSet<>(batch * 2);
        long previous = Long.MIN_VALUE;
        for (int i = 0; i < batch; i++) {
            long id = generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);
            assertThat(id).as("第 %d 个 ID 必须大于前一个（趋势递增）", i + 1).isGreaterThan(previous);
            assertThat(seen.add(id)).as("第 %d 个 ID 与已有 ID 重复: %d", i + 1, id).isTrue();
            previous = id;
        }
        assertThat(seen).hasSize(batch);
        assertThat(generator.mode()).isEqualTo("snowflake");
        assertThat(alert.countOf(0)).as("正常发号不产生 P0 告警").isZero();
    }

    @Test
    @DisplayName("UT-E04：时钟回拨 L1（≤W）退避等待后继续发号，不切号段、不发 P0")
    void utE04Level1RollbackWaitsAndKeepsSnowflake() {
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        // 第一次 t=1_000_000；第二次回拨到 999_500（-500ms ≤ W），等待时钟追平的剧本随后给出 999_600 / 1_000_100。
        FakeTimeSource clock = new FakeTimeSource(1_000_000L, 999_500L, 999_600L, 1_000_100L);
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(
                1L, clock, FakeSegmentSource.range(1L, 1L), alert,
                new DefaultIdGenMetrics(), new SnowflakeIdGenerator.Config());

        long first = generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);
        long second = generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);

        assertThat(second).isGreaterThan(first);
        assertThat(generator.mode()).as("L1 只退避，不切号段").isEqualTo("snowflake");
        assertThat(clock.calls()).as("退避至少重读了一次时钟").isGreaterThanOrEqualTo(4);
        assertThat(alert.countOf(0)).isZero();
        assertThat(W).isEqualTo(5_000L);
    }

    // ── UT-E05 回拨 L2 / L3 ─────────────────────────────────────────────────

    @Test
    @DisplayName("UT-E05：回拨 L2（>W）切号段兜底，mode()=segment、ID 仍唯一、按 bizTag 领取")
    void utE05Level2RollbackSwitchesToSegment() {
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        DefaultIdGenMetrics metrics = new DefaultIdGenMetrics();
        FakeSegmentSource segment = FakeSegmentSource.range(5_000L, 5_010L);
        FakeTimeSource clock = new FakeTimeSource(1_000_000L, 1_000_000L - W - 1L);
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(
                2L, clock, segment, alert, metrics, new SnowflakeIdGenerator.Config());

        long snowflakeId = generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);
        long segmentId = generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);

        assertThat(generator.mode()).isEqualTo("segment");
        assertThat(segmentId).as("L2 首个号取自号段左端").isEqualTo(5_000L);
        assertThat(segmentId).isNotEqualTo(snowflakeId);
        assertThat(segment.requestedTags())
                .as("号段轨按 bizTag 分账")
                .containsExactly(ProdIdGenerator.ITEM_BIZ_TAG);
        assertThat(metrics.clockRollbackTotal()).isEqualTo(1L);
        assertThat(alert.countOf(2)).as("切号段给 P2 提示").isEqualTo(1);
        assertThat(alert.countOf(0)).isZero();
    }

    @Test
    @DisplayName("UT-E05：回拨 L3（号段不可用）拒绝发号 + P0 告警")
    void utE05Level3SegmentFailureFailsFastWithP0() {
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        DefaultIdGenMetrics metrics = new DefaultIdGenMetrics();
        FakeTimeSource clock = new FakeTimeSource(1_000_000L, 1_000_000L - W - 1L);
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(
                3L,
                clock,
                FakeSegmentSource.failing(new IdGenException("号段表不可用（模拟）")),
                alert,
                metrics,
                new SnowflakeIdGenerator.Config());

        generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG);

        assertThatThrownBy(() -> generator.nextId(ProdIdGenerator.ITEM_BIZ_TAG))
                .isInstanceOf(IdGenException.class);
        assertThat(generator.mode()).isEqualTo("segment");
        assertThat(alert.countOf(0)).as("L3 必须 P0").isEqualTo(1);
        assertThat(alert.countContaining("拒绝发号")).isEqualTo(1);
    }

    // ── UT-E06 workerId 撞车与租约 ──────────────────────────────────────────

    @Test
    @DisplayName("UT-E06：workerId 撞车 → 拒绝发号 + P0；正常领取写租约 60s 且可续租")
    void utE06WorkerIdCollisionIsRejectedWithP0() {
        RecordingIdGenAlert collisionAlert = new RecordingIdGenAlert();
        FakeStringRedisOps occupied = new FakeStringRedisOps();
        occupied.put(WorkerIdRegistry.WORKER_KEY_PREFIX + 1L, "other-instance");
        WorkerIdRegistry collided = new WorkerIdRegistry(occupied, collisionAlert);

        assertThatThrownBy(() -> collided.acquire("prod-test"))
                .as("workerId 撞车必须 fast-fail，不得静默换号")
                .isInstanceOf(IdGenException.class);
        assertThat(collisionAlert.countOf(0)).isEqualTo(1);
        assertThat(collisionAlert.countContaining("撞车")).isEqualTo(1);

        FakeStringRedisOps redis = new FakeStringRedisOps();
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        WorkerIdRegistry registry = new WorkerIdRegistry(redis, alert);
        long workerId = registry.acquire("prod-test");

        assertThat(workerId).isEqualTo(1L);
        assertThat(redis.get(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId)).isEqualTo("prod-test");
        assertThat(redis.ttlOf(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId))
                .isEqualTo(WorkerIdRegistry.LEASE_SECONDS);
        registry.renew();
        assertThat(redis.ttlOf(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId))
                .as("续租后租约仍为 60s")
                .isEqualTo(WorkerIdRegistry.LEASE_SECONDS);
        assertThat(alert.alerts()).isEmpty();
    }

    // ── 前缀与 bizTag 口径 ──────────────────────────────────────────────────

    @Test
    @DisplayName("ProdIdGenerator：item 存 long、API 输出 item_；fav_/inq_/skv_ 前缀与 bizTag 口径逐条对齐")
    void prodIdGeneratorPrefixesAndBizTags() {
        FakeIdGenerator fake = new FakeIdGenerator();
        ProdIdGenerator generator = new ProdIdGenerator(fake);

        assertThat(generator.nextFavoriteId()).isEqualTo("fav_1");
        assertThat(generator.nextInquiryId()).isEqualTo("inq_2");
        assertThat(generator.nextSeckillVoucher()).isEqualTo("skv_3");
        assertThat(generator.nextItemIdText()).isEqualTo("item_4");
        assertThat(generator.nextItemId()).as("item_id 存雪花 long").isEqualTo(5L);

        assertThat(fake.tags()).containsExactly(
                ProdIdGenerator.FAVORITE_BIZ_TAG,
                ProdIdGenerator.INQUIRY_BIZ_TAG,
                ProdIdGenerator.SECKILL_BIZ_TAG,
                ProdIdGenerator.ITEM_BIZ_TAG,
                ProdIdGenerator.ITEM_BIZ_TAG);
        assertThat(ProdIdGenerator.ITEM_BIZ_TAG).isEqualTo("item");
        assertThat(ProdIdGenerator.FAVORITE_BIZ_TAG).isEqualTo("favorite");
        assertThat(ProdIdGenerator.INQUIRY_BIZ_TAG).isEqualTo("inquiry");
        assertThat(ProdIdGenerator.SECKILL_BIZ_TAG).isEqualTo("seckill");
        assertThat(ProdIdGenerator.itemIdText(42L)).isEqualTo("item_42");
        assertThat(generator.mode()).isEqualTo("snowflake");
    }

    @Test
    @DisplayName("ProdIdGenerator.bootstrap：启动即 acquire workerId、租约 60s，并可手动续租")
    void bootstrapAcquiresWorkerLeaseAtStartup() {
        FakeStringRedisOps redis = new FakeStringRedisOps();
        RecordingIdGenAlert alert = new RecordingIdGenAlert();
        ProdIdGenerator generator = ProdIdGenerator.bootstrap(
                mock(DataSource.class), redis, alert, "prod-test", Duration.ofSeconds(60));

        try {
            long workerId = 1L;
            assertThat(redis.get(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId)).isEqualTo("prod-test");
            assertThat(redis.ttlOf(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId))
                    .isEqualTo(WorkerIdRegistry.LEASE_SECONDS);
            assertThat(generator.mode()).isEqualTo("snowflake");
            generator.renewWorkerLease();
            assertThat(redis.ttlOf(WorkerIdRegistry.WORKER_KEY_PREFIX + workerId))
                    .isEqualTo(WorkerIdRegistry.LEASE_SECONDS);
            assertThat(alert.alerts()).isEmpty();
        } finally {
            generator.close();
        }
    }
}