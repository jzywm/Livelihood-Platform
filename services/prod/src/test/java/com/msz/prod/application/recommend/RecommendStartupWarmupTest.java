package com.msz.prod.application.recommend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import com.msz.common.redis.StringRedisOps;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.support.RecommendFixture;
import jakarta.annotation.PostConstruct;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.stereotype.Component;

/**
 * W302 / N-01：今日推荐快照启动预热（冷启动首个经网关请求 504 的修复）。
 *
 * <p>证明三件事：</p>
 * <ul>
 *   <li>冷启动（今日/昨日快照都缺）时，启动预热在容器初始化阶段生成今日快照；随后首个读请求
 *       只读今日键、不再现场生成（不写 Redis、不再读 CRED），即走稳态热路径；</li>
 *   <li>预热遵循 {@link RecommendQuery} 的版本口径：今日已存在则跳过且不覆盖；今日缺失但昨日存在
 *       （00:00~02:00 回退窗口）也跳过，不把今日批次提前到 02:00 前生效；</li>
 *   <li>预热失败（CRED 异常 / Redis 不可读）不抛出、不阻断启动，首个请求仍走既有懒加载兜底。</li>
 * </ul>
 *
 * <p>不连真库 / 真 Redis / 真 CRED；也不启动真实服务栈。时间耗费与真实网络耗时不在单测证明范围，
 * 见 08-fix-coldstart/README.md 的「未实测项」。</p>
 */
class RecommendStartupWarmupTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 26);

    private static final LocalDate YESTERDAY = TODAY.minusDays(1);

    private static final String TODAY_KEY = RecommendFixture.keyOf(TODAY);

    private static final String YESTERDAY_KEY = RecommendFixture.keyOf(YESTERDAY);

    private RecommendFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new RecommendFixture();
        fixture.clock.moveTo(TODAY);
        fixture.credit.withProfile("s_1", 92.0d).withProfile("s_2", 70.0d);
        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子（50kg/袋）", "128.00", "袋", "LISTED",
                        "2026-11-20T10:00:00Z")
                .add(9002L, "s_2", "食材", "土鸡蛋", "9.50", "盒", "LISTED",
                        "2026-11-20T11:00:00Z")
                .add(9003L, "s_3", "农资", "地膜", "10.00", "卷", "LISTED",
                        "2026-11-20T12:00:00Z")
                .add(9004L, "s_1", "农资", "待审核商品", "1.00", "袋", "REVIEWING",
                        "2026-11-20T13:00:00Z");
    }

    @Test
    @DisplayName("N-01 冷启动两版皆缺：启动预热生成今日快照，首个读请求只读今日键、不再现场生成")
    void warmUpGeneratesSnapshotSoFirstQueryHitsCacheOnly() {
        RecommendSnapshotTask task = fixture.taskAssumingCredit();
        new RecommendStartupWarmup(task, fixture.store(), fixture.clock).warmUpOnStartup();

        assertThat(fixture.redis.keys()).as("预热写入今日版本，且只写今日版本").containsExactly(TODAY_KEY);
        assertThat(fixture.redis.ttlOf(TODAY_KEY)).isEqualTo(2L * 24L * 60L * 60L);
        int creditReadsAfterWarmUp = fixture.credit.profileReads();
        assertThat(creditReadsAfterWarmUp).as("预热阶段已把信用分读好并写入快照").isEqualTo(3);

        fixture.redis.clearCalls();
        MarketSearchResult first = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(first.items().stream().map(MarketItemSummary::itemId))
                .as("首个请求直接命中预热快照（92 分在前、70 分在后）")
                .containsExactly("item_9001", "item_9002");
        assertThat(fixture.redis.reads())
                .as("首个请求只读今日键：不读昨日、不触发任何现场生成")
                .containsExactly(TODAY_KEY);
        assertThat(fixture.redis.written()).as("首个请求不再回写快照").isEmpty();
        assertThat(fixture.credit.profileReads())
                .as("首个请求不再访问 CRED（生成已在启动预热阶段完成）")
                .isEqualTo(creditReadsAfterWarmUp);
    }

    @Test
    @DisplayName("N-01 今日快照已存在：预热跳过，不重新生成、不覆盖内容与 TTL")
    void warmUpSkipsWhenTodaySnapshotExists() {
        String existing = """
                {"version":"20261126","items":[]}""";
        fixture.redis.seed(TODAY_KEY, existing, 3600L);

        new RecommendStartupWarmup(fixture.taskAssumingCredit(), fixture.store(), fixture.clock)
                .warmUpOnStartup();

        assertThat(fixture.credit.profileReads()).as("已存在快照时不访问 CRED").isZero();
        assertThat(fixture.redis.written()).as("预热不调用 setNx，不覆盖已有版本").isEmpty();
        assertThat(fixture.redis.peek(TODAY_KEY)).isEqualTo(existing);
        assertThat(fixture.redis.ttlOf(TODAY_KEY)).as("既有 TTL 不被改写").isEqualTo(3600L);
        assertThat(fixture.redis.reads()).as("预检只读今日键，直接跳过").containsExactly(TODAY_KEY);
    }

    @Test
    @DisplayName("N-01 昨日快照可回退（00:00~02:00）：预热跳过，不提前生成今日批次")
    void warmUpSkipsWhenYesterdaySnapshotIsAvailable() {
        assertThat(fixture.taskAssumingCredit().generateFor(YESTERDAY)).isTrue();
        int creditReadsAfterYesterday = fixture.credit.profileReads();
        fixture.redis.clearCalls();

        new RecommendStartupWarmup(fixture.taskAssumingCredit(), fixture.store(), fixture.clock)
                .warmUpOnStartup();

        assertThat(fixture.redis.keys()).as("有昨日可回退时不生成今日快照").containsExactly(YESTERDAY_KEY);
        assertThat(fixture.redis.written()).isEmpty();
        assertThat(fixture.credit.profileReads()).isEqualTo(creditReadsAfterYesterday);
        assertThat(fixture.redis.reads())
                .as("预检顺序：今日 → 昨日")
                .containsExactly(TODAY_KEY, YESTERDAY_KEY);

        fixture.redis.clearCalls();
        MarketSearchResult first = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(first.items().stream().map(MarketItemSummary::itemId))
                .as("首个请求仍按 00:00~02:00 口径回退昨日版本")
                .containsExactly("item_9001", "item_9002");
        assertThat(fixture.redis.reads()).containsExactly(TODAY_KEY, YESTERDAY_KEY);
        assertThat(fixture.redis.written()).isEmpty();
    }

    @Test
    @DisplayName("N-01 预热生成失败（CRED 异常）：不抛出、不阻断启动，首请求仍走懒加载兜底")
    void warmUpFailureDoesNotBreakStartupAndLazyFallbackStillWorks() {
        RecommendSnapshotTask failing = new RecommendSnapshotTask(
                fixture.clock, fixture.builderWith(brokenCreditPort()), fixture.store());

        assertThatCode(() -> new RecommendStartupWarmup(failing, fixture.store(), fixture.clock)
                .warmUpOnStartup())
                .as("预热失败只记日志，绝不向容器初始化过程抛出")
                .doesNotThrowAnyException();
        assertThat(fixture.redis.keys()).as("失败未写入任何快照").isEmpty();

        fixture.redis.clearCalls();
        MarketSearchResult first = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(first.items().stream().map(MarketItemSummary::itemId))
                .as("预热失败后，首请求仍由既有懒加载现场生成并作答")
                .containsExactly("item_9001", "item_9002");
        assertThat(fixture.redis.written()).containsExactly(TODAY_KEY);
    }

    @Test
    @DisplayName("N-01 预热预检时 Redis 不可读：不抛出、不阻断启动")
    void warmUpRedisReadFailureDoesNotBreakStartup() {
        RecommendSnapshotStore unavailableStore =
                new RecommendSnapshotStore(throwingReads(), fixture.json());
        RecommendStartupWarmup warmup = new RecommendStartupWarmup(
                fixture.taskAssumingCredit(), unavailableStore, fixture.clock);

        assertThatCode(warmup::warmUpOnStartup).doesNotThrowAnyException();
        assertThat(fixture.redis.keys()).as("预检失败时不会误写快照").isEmpty();
    }

    @Test
    @DisplayName("N-01 预热入口是 @PostConstruct：容器 refresh 时自动执行并写入今日快照")
    void containerInvokesWarmUpDuringRefresh() {
        PostConstruct postConstruct = null;
        try {
            postConstruct = RecommendStartupWarmup.class
                    .getMethod("warmUpOnStartup").getAnnotation(PostConstruct.class);
        } catch (NoSuchMethodException e) {
            throw new AssertionError("warmUpOnStartup 必须存在", e);
        }
        assertThat(postConstruct).as("入口必须由 @PostConstruct 触发，不能只靠手工调用").isNotNull();
        assertThat(RecommendStartupWarmup.class.isAnnotationPresent(Component.class))
                .as("预热组件必须被容器扫描为 Bean").isTrue();

        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(RecommendClock.class, () -> fixture.clock);
            context.registerBean(RecommendSnapshotBuilder.class, () -> fixture.builderAssumingCredit());
            context.registerBean(RecommendSnapshotStore.class, () -> fixture.store());
            context.registerBean(RecommendSnapshotTask.class, () -> fixture.taskAssumingCredit());
            context.register(RecommendStartupWarmup.class);
            context.refresh();

            assertThat(fixture.redis.keys())
                    .as("容器初始化完成即已存在今日快照（先于对外监听端口）")
                    .containsExactly(TODAY_KEY);
        }
    }

    /** CRED 不可用（超时 / 熔断）：生成器直接上抛，任务按既有口径吞掉并保留旧版本。 */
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

    /** Redis 读预检必定失败：模拟启动时 Redis 尚不可用。 */
    private static StringRedisOps throwingReads() {
        return new StringRedisOps() {
            @Override
            public Long incr(String key) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }

            @Override
            public Boolean expire(String key, long seconds) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }

            @Override
            public String get(String key) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }

            @Override
            public String getDel(String key) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }

            @Override
            public Boolean setNx(String key, String value, long ttlSeconds) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }

            @Override
            public Object eval(String script, List<String> keys, List<String> args) {
                throw new IllegalStateException("Redis 不可用（模拟）");
            }
        };
    }
}
