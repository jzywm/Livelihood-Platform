package com.msz.prod.application.recommend;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.support.RecommendFixture;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

/**
 * 任务 9.4 验收：快照生成失败的处理。
 *
 * <p>口径（design D8「生成失败」）：<b>保留上一版</b>（不删旧键）、<b>记 ERROR 日志</b>、
 * <b>保留原 TTL</b>（不续期、不缩短）。因此失败后首页仍能读到昨日版本，不会因一次依赖抖动
 * 变成空页。</p>
 *
 * <p><b>本类只用端口级装配</b>（{@code builderAssumingCredit()} / {@code taskAssumingCredit()}）：
 * 这里要证明的是「生成<b>已经</b>进入取分阶段、CRED 抛异常时怎么办」——若走生产链路的解析装饰器，
 * {@code s_} 号在 P-66 定档前根本到不了 CRED，异常也就无从触发，失败路径反而测不到。无信用分降级
 * 的口径另由 {@code RecommendSnapshotTest} / {@code RecommendQueryTest} 的【无信用分口径】组覆盖，
 * <b>两组不得互相替代</b>。</p>
 */
class RecommendSnapshotFailureTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 26);

    private static final LocalDate YESTERDAY = TODAY.minusDays(1);

    private RecommendFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new RecommendFixture();
        fixture.credit.withProfile("s_1", 92.0d);
        fixture.items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-20T10:00:00Z");
    }

    @Test
    @DisplayName("9.4 生成失败：上一版仍在、TTL 不变、记 ERROR，且不删键不改 TTL")
    void failedGenerationKeepsPreviousVersionAndTtl() {
        fixture.clock.moveTo(YESTERDAY);
        assertThat(fixture.taskAssumingCredit().generateFor(YESTERDAY)).isTrue();
        String yesterdayKey = RecommendFixture.keyOf(YESTERDAY);
        String oldBody = fixture.redis.peek(yesterdayKey);
        Long oldTtl = fixture.redis.ttlOf(yesterdayKey);
        assertThat(oldTtl).isEqualTo(172_800L);

        fixture.clock.moveTo(TODAY);
        fixture.redis.clearCalls();
        RecommendSnapshotTask failing = new RecommendSnapshotTask(
                fixture.clock, fixture.builderWith(brokenCreditPort()), fixture.store());

        Logger logger = (Logger) LoggerFactory.getLogger(RecommendSnapshotTask.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        boolean written;
        try {
            written = failing.generateFor(TODAY);
        } finally {
            logger.detachAppender(appender);
        }

        assertThat(written).isFalse();
        assertThat(fixture.redis.keys()).as("今日版本未写入").doesNotContain(RecommendFixture.keyOf(TODAY));
        assertThat(fixture.redis.peek(yesterdayKey)).as("旧键内容原样保留").isEqualTo(oldBody);
        assertThat(fixture.redis.ttlOf(yesterdayKey)).as("原 TTL 未被改动").isEqualTo(oldTtl);
        assertThat(fixture.redis.expires()).as("失败路径不做续期/改期").isEmpty();
        assertThat(fixture.redis.deletes()).as("失败路径不删旧键").isEmpty();
        assertThat(fixture.redis.written()).as("失败在生成段就结束，未尝试写 Redis").isEmpty();

        assertThat(appender.list)
                .as("失败必须记 ERROR（可观测，不静默）")
                .anySatisfy(event -> {
                    assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                    assertThat(event.getFormattedMessage())
                            .contains("保留上一版")
                            .contains("20261126");
                });

        fixture.redis.clearCalls();
        MarketSearchResult stillReadable = fixture.query().query(1, 20, null);
        assertThat(stillReadable.items().stream().map(MarketItemSummary::itemId))
                .as("失败后首页仍可读上一版")
                .containsExactly("item_9401");
        assertThat(fixture.redis.reads()).contains(RecommendFixture.keyOf(TODAY), yesterdayKey);
    }

    @Test
    @DisplayName("9.4 写入阶段失败同样保留上一版（Redis 抖动不导致旧键丢失）")
    void failedWriteKeepsPreviousVersion() {
        fixture.clock.moveTo(YESTERDAY);
        assertThat(fixture.taskAssumingCredit().generateFor(YESTERDAY)).isTrue();
        String yesterdayKey = RecommendFixture.keyOf(YESTERDAY);
        String oldBody = fixture.redis.peek(yesterdayKey);

        fixture.clock.moveTo(TODAY);
        RecommendSnapshotTask failing = new RecommendSnapshotTask(
                fixture.clock, fixture.builderAssumingCredit(),
                new RecommendSnapshotStore(throwingWrites(), fixture.json()));

        assertThat(failing.generateFor(TODAY)).isFalse();
        assertThat(fixture.redis.peek(yesterdayKey)).as("写入失败不影响旧版本").isEqualTo(oldBody);
        assertThat(fixture.redis.ttlOf(yesterdayKey)).isEqualTo(172_800L);
        assertThat(fixture.redis.expires()).isEmpty();
        assertThat(fixture.redis.deletes()).isEmpty();
    }

    /** CRED 不可用（超时 / 熔断）：生成器直接上抛，任务必须吞掉并保留上一版。 */
    private static CreditReadPort brokenCreditPort() {
        return new CreditReadPort() {
            @Override
            public Optional<CreditProfile> findCreditProfile(String subjectId) {
                throw new IllegalStateException("CRED 读超时（模拟）");
            }

            @Override
            public RedBlackStatus findRedBlackStatus(String subjectId) {
                return RedBlackStatus.NONE;
            }
        };
    }

    /** 写路径必定失败的 Redis 替身：读仍正常（断言旧键内容用）。 */
    private StringRedisOps throwingWrites() {
        return new StringRedisOps() {
            @Override
            public Long incr(String key) {
                throw new IllegalStateException("Redis 写不可用（模拟）");
            }

            @Override
            public Boolean expire(String key, long seconds) {
                throw new IllegalStateException("Redis 写不可用（模拟）");
            }

            @Override
            public String get(String key) {
                return fixture.redis.peek(key);
            }

            @Override
            public String getDel(String key) {
                throw new IllegalStateException("Redis 写不可用（模拟）");
            }

            @Override
            public Boolean setNx(String key, String value, long ttlSeconds) {
                throw new IllegalStateException("Redis 写不可用（模拟）");
            }

            @Override
            public Object eval(String script, List<String> keys, List<String> args) {
                throw new IllegalStateException("Redis 写不可用（模拟）");
            }
        };
    }
}