package com.msz.prod.application.assist;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.pojo.bo.AssistCandidateSet;
import com.msz.prod.pojo.bo.AssistCandidateValue;
import com.msz.prod.pojo.dto.AssistRequestBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.ReadFixture;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 采购决策辅助（{@link AssistQuery}）的品类收敛、放心过滤与价格区间拼装。
 *
 * <p>覆盖 {@code AssistTest} 之外的边界：请求体为 {@code null}、品类为 {@code null}、
 * 供应商列 {@code null}/纯空白（存量脏行不得成为候选）、价格全为 {@code null} 的供应商
 * （区间输出 {@code null} 而不是 {@code ¥0.00}）、计价单位缺失（不带 {@code /单位} 后缀）。</p>
 *
 * <p>断言对象是「哪些供应商入选、区间文案长什么样」：价格区间是采购方唯一能看到的价格信息，
 * 平台不代定价（R-08），拼错或补 0 都会误导决策。</p>
 *
 * <h2>两组用例，两条不同的链路（本变更的核心语义，P-66）</h2>
 *
 * <p><b>① 规则组</b>（{@code assistsRules*()} → {@link ReadFixture#assistAssumingCredit()}）：
 * 验证品类收敛、价格区间、排序、{@code trustOnly} 这些<b>规则本身</b>。它们必须能观察到
 * 「有信用分」的输入，否则「≥80 入选」「≥85 放心」这类规则无法被测出。使用端口级替身
 * {@code creditAssumingAuthorityResolved} 假设「权威映射已定档」，<b>不改商品行的供应商号</b>
 * （调用面收到的仍是 {@code s_1}），故不声明任何换算规则、也不绕过解析点——它替换的是
 * {@code CreditReadPort} 这一端口契约的实现。</p>
 *
 * <p><b>② fail-closed 组</b>（{@code withoutResolvableSubjectId*} → {@link ReadFixture#assist()}）：
 * 走<b>与生产同构的装配</b>（带 {@code CredSubjectResolver} 装饰器）。{@code P-66} 定档前
 * {@code s_} 前缀供应商号一律「未解析」，故<b>所有供应商都拿不到分 → 一个候选都不入选</b>，
 * 且<b>一次 CRED 请求都不发</b>。这是本变更要锁死的新语义：宁可「无候选」，也不拿错误主体号
 * 换分数。</p>
 */
class AssistQueryGuardTest {

    private static final String LISTED = "LISTED";

    private ReadFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        // 规则组的信用分来源：端口级替身（假设权威映射已定档，见类 Javadoc ①）。
        fixture.creditAssumingAuthorityResolved.withProfile("s_1", 90.0d)
                .withProfile("s_2", 82.0d)
                .withProfile("s_3", 95.0d)
                .withProfile("s_5", 90.0d)
                .withProfile("s_6", 88.0d)
                .withProfile("s_7", 88.0d);
        // fail-closed 组的诱饵：即便 CRED 侧「恰好」有以供应商号为键的记录，也不得去查
        // （供应商号不是权威主体号，真实 CRED 会回 400 + 1002）。
        fixture.credit.withProfile("s_1", 90.0d)
                .withProfile("s_2", 82.0d)
                .withProfile("s_3", 95.0d)
                .withProfile("s_5", 90.0d)
                .withProfile("s_6", 88.0d)
                .withProfile("s_7", 88.0d);
        fixture.items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", LISTED,
                        "2026-11-20T10:00:00Z")
                .add(9402L, "s_1", "农资", "小麦种子二号", "118.00", "袋", LISTED,
                        "2026-11-21T10:00:00Z")
                .add(9403L, "s_2", "农资", "玉米种子", "98.00", "袋", LISTED,
                        "2026-11-21T11:00:00Z")
                .add(9404L, "s_3", "农机", "喷雾器", "256.00", "台", LISTED,
                        "2026-11-21T12:00:00Z")
                .add(9405L, "s_5", "农资", "无价商品", null, "袋", LISTED,
                        "2026-11-21T13:00:00Z")
                .add(9406L, "s_6", "农资", "无单位商品", "50.00", null, LISTED,
                        "2026-11-21T14:00:00Z")
                .add(9407L, "s_7", "农资", "空白单位商品", "60.00", "   ", LISTED,
                        "2026-11-21T15:00:00Z");
        fixture.items.add(rowWithSupplier(9408L, null))
                .add(rowWithSupplier(9409L, "   "));
    }

    // ─────────────────────────── ① 规则组（端口级：假设权威映射已定档） ───────────────────────────

    @Test
    @DisplayName("【规则组】请求体为 null：等价于全部条件未提供，候选按信用分降序、同分按编号升序")
    void nullRequestMeansNoFilter() {
        AssistCandidateSet result = fixture.assistAssumingCredit().assist(null);

        assertThat(result.candidates()).extracting(AssistCandidateValue::supplierId)
                .as("信用分降序：s_3(95) > s_1(90)=s_5(90) > s_6(88)=s_7(88) > s_2(82)")
                .containsExactly("s_3", "s_1", "s_5", "s_6", "s_7", "s_2");
        assertThat(result.insufficient()).as("6 名候选 ≥ MIN_CANDIDATES").isFalse();
        assertThat(result.notice()).isNull();
    }

    @Test
    @DisplayName("【规则组】品类为 null 与纯空白都按「不筛选」处理；非空品类做精确匹配")
    void categoryFilter() {
        AssistCandidateSet nullCategory = fixture.assistAssumingCredit().assist(
                request(null, null));
        assertThat(nullCategory.candidates()).hasSize(6);

        AssistCandidateSet blankCategory = fixture.assistAssumingCredit().assist(request("   ", null));
        assertThat(blankCategory.candidates()).hasSize(6);

        AssistCandidateSet agri = fixture.assistAssumingCredit().assist(request("农资", null));
        assertThat(agri.candidates()).extracting(AssistCandidateValue::supplierId)
                .as("s_3 的在售商品属于农机品类，被排除")
                .containsExactly("s_1", "s_5", "s_6", "s_7", "s_2");

        AssistCandidateSet machinery = fixture.assistAssumingCredit().assist(request("农机", null));
        assertThat(machinery.candidates()).extracting(AssistCandidateValue::supplierId)
                .containsExactly("s_3");
    }

    @Test
    @DisplayName("【规则组】trustOnly=true：只留信用分 ≥85 的放心供应商，s_2（82）被排除")
    void trustOnlyKeepsTrustedSuppliers() {
        AssistCandidateSet result = fixture.assistAssumingCredit().assist(request("农资", Boolean.TRUE));

        assertThat(result.candidates()).extracting(AssistCandidateValue::supplierId)
                .containsExactly("s_1", "s_5", "s_6", "s_7");
        assertThat(result.candidates()).allSatisfy(
                candidate -> assertThat(candidate.trusted()).isTrue());
    }

    @Test
    @DisplayName("【规则组】价格区间：按在售商品最小~最大值，单位只在有值时拼接")
    void priceRangeFormatting() {
        AssistCandidateSet result = fixture.assistAssumingCredit().assist(request("农资", null));

        assertThat(priceRangeOf(result, "s_1")).isEqualTo("¥118.00~128.00/袋");
        assertThat(priceRangeOf(result, "s_6")).as("无计价单位时不拼 /单位").isEqualTo("¥50.00");
        assertThat(priceRangeOf(result, "s_7")).as("空白计价单位等同缺失").isEqualTo("¥60.00");
        assertThat(priceRangeOf(result, "s_5")).as("价格全空不给区间，也不补 ¥0.00").isNull();
    }

    @Test
    @DisplayName("【规则组】供应商列为 null / 纯空白的存量行不作为候选（也不报错）")
    void dirtySupplierRowsAreSkipped() {
        AssistCandidateSet result = fixture.assistAssumingCredit().assist(null);

        assertThat(result.candidates()).extracting(AssistCandidateValue::supplierId)
                .doesNotContainNull()
                .doesNotContain("");
        assertThat(result.candidates()).allSatisfy(candidate ->
                assertThat(candidate.itemIds()).noneMatch(id -> id.equals("item_9408") || id.equals("item_9409")));
        assertThat(priceRangeOf(result, "s_5")).isNull();
        assertThat(result.candidates().stream()
                .filter(candidate -> candidate.supplierId().equals("s_5"))
                .findFirst()
                .orElseThrow()
                .itemIds()).as("价格为空不影响该商品进入候选").containsExactly("item_9405");
    }

    @Test
    @DisplayName("【规则组】候选不足：少于 MIN_CANDIDATES 时 insufficient=true 并给提示文案")
    void insufficientCandidatesCarryNotice() {
        ReadFixture single = new ReadFixture();
        single.creditAssumingAuthorityResolved.withProfile("s_1", 90.0d);
        single.credit.withProfile("s_1", 90.0d);
        single.items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", LISTED,
                "2026-11-20T10:00:00Z");

        AssistCandidateSet result = single.assistAssumingCredit().assist(request("农资", null));

        assertThat(result.candidates()).hasSize(1);
        assertThat(result.insufficient()).isTrue();
        assertThat(result.notice()).isEqualTo(AssistQuery.INSUFFICIENT_NOTICE);
    }

    // ───────────────────── ② fail-closed 组（与生产同构：带解析装饰器的端口） ─────────────────────

    @Test
    @DisplayName("【fail-closed】供应商号无权威主体号 → 全部供应商拿不到分 → 一个候选都不入选（P-66）")
    void withoutResolvableSubjectIdNoSupplierIsEligible() {
        AssistCandidateSet result = fixture.assist().assist(null);

        assertThat(result.candidates())
                .as("P-66 定档前 s_ 前缀一律未解析 → creditScore=0 < 80 门槛 → 无人入选，"
                        + "不得用账户号加前缀换分数")
                .isEmpty();
        assertThat(result.insufficient()).isTrue();
        assertThat(result.notice()).isEqualTo(AssistQuery.INSUFFICIENT_NOTICE);
    }

    @Test
    @DisplayName("【fail-closed】未解析时不发 CRED 请求：供应商号绝不原样送出（P-66）")
    void withoutResolvableSubjectIdNoCredRequestIsSent() {
        fixture.assist().assist(null);

        assertThat(fixture.credit.profileReads())
                .as("解析不出主体号 → 直接按无信用分降级，一次请求都不发；"
                        + "若实现把 s_ 号透传，这里会大于 0")
                .isZero();
    }

    private static String priceRangeOf(AssistCandidateSet result, String supplierId) {
        // 用 toList() 而非 findFirst()：priceRange 本身允许为 null，findFirst 会把它当成空流抛 NPE。
        java.util.List<String> ranges = result.candidates().stream()
                .filter(candidate -> supplierId.equals(candidate.supplierId()))
                .map(AssistCandidateValue::priceRange)
                .toList();
        return ranges.isEmpty() ? null : ranges.get(0);
    }

    private static AssistRequestBody request(String category, Boolean trustOnly) {
        return new AssistRequestBody(category, null, null, null, trustOnly, null, null);
    }

    private static ItemEntity rowWithSupplier(long itemId, String supplierId) {
        ItemEntity row = new ItemEntity();
        row.setItemId(itemId);
        row.setSupplierId(supplierId);
        row.setCategory("农资");
        row.setName("脏行商品" + itemId);
        row.setPrice(new BigDecimal("10.00"));
        row.setUnit("袋");
        row.setStatus(LISTED);
        row.setCreatedAt(java.time.Instant.parse("2026-11-21T16:00:00Z"));
        row.setUpdatedAt(row.getCreatedAt());
        return row;
    }
}
