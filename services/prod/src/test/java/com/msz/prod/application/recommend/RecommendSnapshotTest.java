package com.msz.prod.application.recommend;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.msz.prod.support.RecommendFixture;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;

/**
 * 任务 9.1 验收：推荐快照生成（每日 02:00 / {@code Asia/Shanghai}、版本键、{@code setNx} 写一次、
 * TTL 2 天）。
 *
 * <p><b>缓存键含快照版本号</b>（{@code UT-E08}）：键形态 {@code prod:recommend:snapshot:{yyyyMMdd}}，
 * 版本号取 {@code Asia/Shanghai} 的生成日，本类逐字断言键名与 JSON 内的 {@code version}。</p>
 *
 * <p>不连真库 / 真 Redis / 真 CRED：数据来自 {@code FakeItemMapper}，信用分来自组 5 端口的
 * {@code FakeCreditReadPort}，Redis 是内存替身（带调用记录）。也不等到 02:00——直接调用生成方法，
 * cron / zone 用注解断言钉死。</p>
 *
 * <p><b>两套装配，各证一件事，不得互相替代</b>（design D3）：</p>
 * <ul>
 *   <li><b>【规则组】</b>用 {@code fixture.taskAssumingCredit()}：端口级替身，
 *       <b>假设</b>「解析点总能给出主体号」。证明的是「候选口径（只收 LISTED）+ 信用加权排序 +
 *       同分稳定 + 快照形状」这些<b>规则本身</b>——P-66 定档后它们必须一字不差地成立；</li>
 *   <li><b>【无信用分口径】</b>用 {@code fixture.task()}：<b>生产装配</b>（带主体号解析装饰器）。
 *       证明的是「{@code s_} 号解析不出主体号时，候选为空 / 不发 CRED 请求 / 页面仍 200」。
 *       这一条<b>不能</b>用规则组替身替代——用替身去断言降级等于把要证明的事预设成假的。</li>
 * </ul>
 */
class RecommendSnapshotTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 26);

    private static final String TODAY_KEY = "prod:recommend:snapshot:20261126";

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
        fixture.items.details(9001L, "b_20261120001", "50kg/袋", "[\"oss://seed.jpg\"]", "[]");
    }

    @Test
    @DisplayName("【规则组】9.1 生成今日快照：键含版本号、TTL 2 天、只收「在售 + 信用分可用」、按信用加权排序")
    void generatesVersionedSnapshotWithTwoDayTtl() throws Exception {
        boolean written = fixture.taskAssumingCredit().generateFor(TODAY);

        assertThat(written).as("首次生成应写入").isTrue();
        assertThat(fixture.redis.keys()).containsExactly(TODAY_KEY);
        assertThat(fixture.redis.ttlOf(TODAY_KEY))
                .as("快照 TTL 固定 2 天（今日 + 昨日回退都可读）")
                .isEqualTo(2L * 24L * 60L * 60L);

        JsonNode snapshot = fixture.json().readTree(fixture.redis.peek(TODAY_KEY));
        assertThat(snapshot.path("version").asText())
                .as("UT-E08：缓存键/内容都必须带快照版本号")
                .isEqualTo("20261126");
        assertThat(snapshot.path("items").size()).isEqualTo(2);
        assertThat(snapshot.at("/items/0/itemId").asText())
                .as("信用加权：92 分在 70 分之前（价格不参与排序）")
                .isEqualTo("item_9001");
        assertThat(snapshot.at("/items/0/creditScore").asDouble()).isEqualTo(92.0d);
        assertThat(snapshot.at("/items/1/itemId").asText()).isEqualTo("item_9002");
        assertThat(snapshot.at("/items/1/creditScore").asDouble()).isEqualTo(70.0d);

        assertThat(snapshot.toString())
                .as("s_3 无信用分记录 → 不入推荐；REVIEWING 不是候选（只取 LISTED）")
                .doesNotContain("item_9003", "item_9004");
        assertThat(fixture.credit.profileReads())
                .as("每个供应商在一次生成内只读一次信用分（含未评级的那家）")
                .isEqualTo(3);
    }

    @Test
    @DisplayName("【无信用分口径】生产链路生成今日快照：s_ 号解析不出主体号 → 候选为空、零 CRED 请求、"
            + "快照仍是合法空快照（P-66）")
    void productionChainDegradesEverySupplierToNoScore() throws Exception {
        boolean written = fixture.task().generateFor(TODAY);

        assertThat(written).as("「没有候选」也是一份合法快照，照常写一次，不因此失败").isTrue();
        assertThat(fixture.redis.keys()).containsExactly(TODAY_KEY);

        JsonNode snapshot = fixture.json().readTree(fixture.redis.peek(TODAY_KEY));
        assertThat(snapshot.path("version").asText())
                .as("空快照同样带版本号，读路径才能按版本整页取数").isEqualTo("20261126");
        assertThat(snapshot.path("items").isArray())
                .as("items 必须是数组而不是缺字段/null（契约形状不因降级而变化）").isTrue();
        assertThat(snapshot.path("items")).as("P-66 定档前没有任何供应商能拿到可信分数")
                .isEmpty();
        assertThat(snapshot.toString())
                .as("降级不是「写 0 分凑行」：没有任何行，也就没有 creditScore 冒充分数")
                .doesNotContain("item_9001", "item_9002", "creditScore");
        assertThat(fixture.credit.profileReads())
                .as("解析不出主体号 → MUST NOT 发 CRED 请求；若实现退回「透传/拼接 s_ 号」，这里会大于 0")
                .isZero();
    }

    @Test
    @DisplayName("【P-66 方案②】生产链路：登记方写入 cred_subject_id → 按权威主体号取分 → 推荐快照含该商品")
    void productionChainIncludesItemWhenAuthoritativeMappingExists() throws Exception {
        fixture.bindings.bind(1002L, "s_1", "ACTIVE", "m_2004");
        fixture.credit.withProfile("m_2004", 92.0d);

        boolean written = fixture.task().generateFor(TODAY);

        assertThat(written).isTrue();
        JsonNode snapshot = fixture.json().readTree(fixture.redis.peek(TODAY_KEY));
        assertThat(snapshot.path("items").size())
                .as("s_1 有权威映射 m_2004，按该主体号取到 92 分后入选；s_2/s_3 无映射仍按无信用分降级")
                .isEqualTo(1);
        assertThat(snapshot.at("/items/0/itemId").asText()).isEqualTo("item_9001");
        assertThat(snapshot.at("/items/0/creditScore").asDouble()).isEqualTo(92.0d);
        assertThat(snapshot.toString()).doesNotContain("item_9002", "item_9003");
        assertThat(fixture.credit.profileReads())
                .as("只有有权威映射的 s_1 发出一次 CRED 请求；未解析的供应商不发请求")
                .isEqualTo(1);
    }

    @Test
    @DisplayName("【P-66 方案②】生产链路：绑定行存在但 cred_subject_id 为空 → 仍降级为无信用分，快照不含该商品")
    void productionChainExcludesItemWhenMappingIsBlank() throws Exception {
        fixture.bindings.bind(1002L, "s_1", "ACTIVE", "  ");
        fixture.credit.withProfile("m_2004", 92.0d);

        boolean written = fixture.task().generateFor(TODAY);

        assertThat(written).isTrue();
        JsonNode snapshot = fixture.json().readTree(fixture.redis.peek(TODAY_KEY));
        assertThat(snapshot.path("items")).isEmpty();
        assertThat(fixture.credit.profileReads()).isZero();
    }

    @Test
    @DisplayName("9.1 setNx 写一次即不可覆盖：同版本已存在时不改写既有内容")
    void doesNotOverwriteExistingVersion() {
        String existing = """
                {"version":"20261126","items":[]}""";
        fixture.redis.seed(TODAY_KEY, existing, 3600L);

        boolean written = fixture.task().generateFor(TODAY);

        assertThat(written).as("同版本已存在 → 不覆盖，返回 false").isFalse();
        assertThat(fixture.redis.peek(TODAY_KEY)).isEqualTo(existing);
        assertThat(fixture.redis.ttlOf(TODAY_KEY)).as("既有快照 TTL 不被改写").isEqualTo(3600L);
        assertThat(fixture.redis.written()).containsExactly(TODAY_KEY);
        assertThat(fixture.redis.expires()).isEmpty();
        assertThat(fixture.redis.deletes()).as("生成链路没有删除原语调用").isEmpty();
    }

    @Test
    @DisplayName("9.1 定时声明：每日 02:00 / Asia/Shanghai，且 @EnableScheduling 生效")
    void scheduleDeclarationIsDailyAtTwoInShanghai() throws NoSuchMethodException {
        Scheduled scheduled = RecommendSnapshotTask.class
                .getMethod("generateDailySnapshot")
                .getAnnotation(Scheduled.class);

        assertThat(scheduled).as("generateDailySnapshot 必须是定时入口").isNotNull();
        assertThat(scheduled.cron()).isEqualTo("0 0 2 * * *");
        assertThat(scheduled.zone()).isEqualTo("Asia/Shanghai");
        assertThat(RecommendSnapshotTask.class.isAnnotationPresent(EnableScheduling.class))
                .as("定时开关必须打开，否则 02:00 生成不会发生")
                .isTrue();
        assertThat(SystemRecommendClock.ZONE).isEqualTo(ZoneId.of("Asia/Shanghai"));
        assertThat(RecommendSnapshotStore.versionOf(TODAY)).isEqualTo("20261126");
        assertThat(RecommendSnapshotStore.keyOf("20261126")).isEqualTo(TODAY_KEY);
        assertThat(RecommendSnapshotStore.TTL_SECONDS).isEqualTo(172_800L);
    }

    @Test
    @DisplayName("9.1 @EnableScheduling 在容器里真的生效（定时后处理器被注册，02:00 才会触发）")
    void schedulingIsActuallyEnabledInAContainer() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(RecommendClock.class, () -> fixture.clock);
            context.registerBean(RecommendSnapshotBuilder.class, () -> fixture.builder());
            context.registerBean(RecommendSnapshotStore.class, () -> fixture.store());
            context.register(RecommendSnapshotTask.class);
            context.refresh();

            assertThat(context.getBeanNamesForType(ScheduledAnnotationBeanPostProcessor.class))
                    .as("@EnableScheduling 必须真正打开定时后处理（不只是注解声明）")
                    .hasSize(1);
            assertThat(context.getBean(RecommendSnapshotTask.class)).isNotNull();
        }
    }

    @Test
    @DisplayName("9.1 定时入口按注入时钟取「今天」，生成日即版本号")
    void scheduledEntryUsesInjectedClock() {
        fixture.clock.moveTo(LocalDate.of(2026, 12, 1));

        fixture.task().generateDailySnapshot();

        assertThat(fixture.redis.keys()).containsExactly(RecommendFixture.keyOf(LocalDate.of(2026, 12, 1)));
        assertThat(fixture.redis.keys().get(0)).isEqualTo("prod:recommend:snapshot:20261201");
    }
}
