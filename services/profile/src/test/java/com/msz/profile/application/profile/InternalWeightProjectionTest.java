package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.InternalProfileView;
import com.msz.profile.pojo.vo.ProfileWeightView;
import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.1 的投影单元用例：{@link InternalWeightProjection} 的三源合并、去重、排序 / 截断与字段口径。
 *
 * <p><b>为什么单测 + 端点用例都要有</b>：端点用例证明「三条来源能一起出现在响应里」，
 * 但 Mapper 替身已经先按 {@code status = 'ACTIVE'} 过滤了一遍，于是「{@code DISABLED} / {@code DELETED}
 * 行被投影层挡住」这条纵深防御在端点层<b>测不到</b>。本类直接把非 {@code ACTIVE} 行喂给投影，
 * 才能证明 R4 的第二道口子真的在（不是靠 Mapper 兜着）。</p>
 *
 * <p><b>同时守住的两条红线</b>：{@code evidence} 必须是字符串（不是 JSON 结构体）、
 * {@code confidence} / {@code sampleSize} 无样本时是 {@code null}（不编造 0 / 1，R2）；
 * 响应 / 权重视图<b>没有任何价格类字段</b>（spec「习惯权重只进排序不进定价」，R5）。</p>
 */
class InternalWeightProjectionTest {

    /** 价格语义字段名（大小写不敏感；与 {@code ProfileNoPricingFieldsTest} 同口径）。 */
    private static final Pattern PRICING_FIELD =
            Pattern.compile(".*(price|amount|discount).*", Pattern.CASE_INSENSITIVE);

    private static final String HABIT_ACTIVE = "ACTIVE";
    private static final String HABIT_DISABLED = "DISABLED";
    private static final String HABIT_DELETED = "DELETED";

    // ------------------------------------------------------------- 三源合并

    @Test
    @DisplayName("5.1 三源合并：PROFILE_TAG + HABIT + HABIT_FACTOR 同时出现，按 weight 降序")
    void projectsThreeSourcesSortedByWeightDesc() {
        List<ProfileWeightView> tags = List.of(tag("品类偏好"), tag("城市"));
        List<ProfileHabit> habits = List.of(
                habit(HABIT_ACTIVE, "CATEGORY_PREF", "CAT_FOOD_GRAIN", "0.90", "0.80", 30,
                        "[{\"summary\":\"近 90 天 8 次食材类浏览\"}]"),
                habit(HABIT_ACTIVE, "PRICE_BAND", "LOW", "0.40", "0.60", 12, null));
        List<ProfileHabitFactor> factors = List.of(
                factor(HABIT_ACTIVE, "PRICE", "0.75", "0.70", 120, "[{\"summary\":\"近 90 天 12 次比价\"}]"),
                factor(HABIT_ACTIVE, "TRACE", "0.10", "0.50", 25, null));

        List<ProfileWeightView> weights = InternalWeightProjection.project(tags, habits, factors);

        assertThat(weights).extracting(ProfileWeightView::source).contains(
                InternalWeightProjection.SOURCE_PROFILE_TAG,
                InternalWeightProjection.SOURCE_HABIT,
                InternalWeightProjection.SOURCE_HABIT_FACTOR);
        assertThat(weights).extracting(ProfileWeightView::weight)
                .as("合并后按 weight 降序（不是按来源分组）")
                .containsExactly(1.0, 1.0, 0.90, 0.75, 0.40, 0.10);
        assertThat(weights).extracting(ProfileWeightView::factorCode)
                .containsExactly("品类偏好", "城市", "CATEGORY_PREF", "PRICE", "PRICE_BAND", "TRACE");
    }

    @Test
    @DisplayName("5.1 evidence 是字符串摘要、confidence/sampleSize 如实（有样本给值、无样本给 null）")
    void mapsEvidenceConfidenceAndSampleSizeTruthfully() {
        List<ProfileWeightView> weights = InternalWeightProjection.project(List.of(),
                List.of(habit(HABIT_ACTIVE, "CATEGORY_PREF", "CAT_FOOD_GRAIN", "0.90", "0.80", 30,
                                "[{\"summary\":\"近 90 天 8 次食材类浏览\"}]"),
                        habit(HABIT_ACTIVE, "PRICE_BAND", "LOW", "0.40", null, 0, null)),
                List.of(factor(HABIT_ACTIVE, "PRICE", "0.75", "0.70", 120, null)));

        ProfileWeightView habitWithEvidence = weights.get(0);
        assertThat(habitWithEvidence.factorCode()).isEqualTo("CATEGORY_PREF");
        assertThat(habitWithEvidence.evidence()).isEqualTo("近 90 天 8 次食材类浏览");
        assertThat(habitWithEvidence.evidence()).as("evidence 必须是字符串摘要，不是 JSON 结构体")
                .doesNotContain("{", "}", "occurredAt");
        assertThat(habitWithEvidence.confidence()).isEqualTo(0.80);
        assertThat(habitWithEvidence.sampleSize()).isEqualTo(30);

        ProfileWeightView factorWeight = weights.get(1);
        assertThat(factorWeight.source()).isEqualTo(InternalWeightProjection.SOURCE_HABIT_FACTOR);
        assertThat(factorWeight.evidence()).as("证据列缺失时陈述结论事实，不编造证据")
                .isEqualTo("购买影响因素：PRICE");

        ProfileWeightView noSample = weights.get(2);
        assertThat(noSample.factorCode()).isEqualTo("PRICE_BAND");
        assertThat(noSample.confidence()).as("无置信度 → null，不编造 0 / 1").isNull();
        assertThat(noSample.sampleSize()).as("无样本 → null，不编造 0").isNull();
    }

    @Test
    @DisplayName("5.1 同来源同码只留权重最大的一条（不重复叠加），不同来源不合并")
    void deduplicatesSameFactorCodeWithinSource() {
        List<ProfileWeightView> tags = List.of(
                new ProfileWeightView("PRICE", 1.0, InternalWeightProjection.SOURCE_PROFILE_TAG, null, null, "主动完善：PRICE"));
        List<ProfileHabitFactor> factors = List.of(
                factor(HABIT_ACTIVE, "PRICE", "0.40", null, 10, null),
                factor(HABIT_ACTIVE, "PRICE", "0.70", null, 40, null));

        List<ProfileWeightView> weights = InternalWeightProjection.project(tags, List.of(), factors);

        assertThat(weights).hasSize(2);
        assertThat(weights).extracting(ProfileWeightView::source).containsExactlyInAnyOrder(
                InternalWeightProjection.SOURCE_PROFILE_TAG, InternalWeightProjection.SOURCE_HABIT_FACTOR);
        ProfileWeightView factorWeight = weights.stream()
                .filter(weight -> InternalWeightProjection.SOURCE_HABIT_FACTOR.equals(weight.source()))
                .findFirst().orElseThrow();
        assertThat(factorWeight.weight()).as("同码保留最大权重，不求和也不留两条").isEqualTo(0.70);
    }

    @Test
    @DisplayName("5.1 上限 20 条：截断掉的是权重最小的条目")
    void truncatesToTwentyDroppingSmallestWeights() {
        List<ProfileWeightView> tags = new ArrayList<>();
        for (int i = 1; i <= 18; i++) {
            tags.add(tag("维度" + i));
        }
        // 九个不同因素码，权重 0.9 → 0.1 递减：合并 27 条，截断后只剩标签 + 0.9 + 0.8
        String[] codes = {"PRICE", "CREDIT", "TRACE", "REVIEW", "DELIVERY", "BRAND", "PROMO", "SPEC", "FRESHNESS"};
        List<ProfileHabitFactor> factors = new ArrayList<>();
        for (int i = 0; i < codes.length; i++) {
            factors.add(factor(HABIT_ACTIVE, codes[i], BigDecimal.valueOf(9 - i).movePointLeft(1).toPlainString(),
                    null, 10, null));
        }

        List<ProfileWeightView> weights = InternalWeightProjection.project(tags, List.of(), factors);

        assertThat(weights).hasSize(InternalWeightProjection.MAX_WEIGHTS);
        assertThat(weights).extracting(ProfileWeightView::weight)
                .as("降序且只保留前 20 名").containsExactly(
                        1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
                        1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.9, 0.8);
        assertThat(weights).extracting(ProfileWeightView::factorCode)
                .as("被截断的是最小权重（0.7 / 0.6 …），不是最大的")
                .doesNotContain("TRACE", "REVIEW", "DELIVERY", "BRAND", "PROMO", "SPEC", "FRESHNESS")
                .contains("PRICE", "CREDIT");
    }

    @Test
    @DisplayName("5.1 R4 纵深防御：DISABLED / DELETED 的习惯与因素行不进投影（ACTIVE 保留）")
    void skipsDisabledAndDeletedRows() {
        List<ProfileHabit> habits = List.of(
                habit(HABIT_ACTIVE, "CATEGORY_PREF", "CAT_FOOD_GRAIN", "0.90", "0.80", 30, null),
                habit(HABIT_DISABLED, "PRICE_BAND", "LOW", "0.80", "0.70", 20, null),
                habit(HABIT_DELETED, "TIME_WINDOW", "MORNING", "0.70", "0.60", 10, null));
        List<ProfileHabitFactor> factors = List.of(
                factor(HABIT_ACTIVE, "PRICE", "0.75", "0.70", 120, null),
                factor(HABIT_DISABLED, "TRACE", "0.65", "0.60", 60, null),
                factor(HABIT_DELETED, "CREDIT", "0.55", "0.50", 30, null));

        List<ProfileWeightView> weights = InternalWeightProjection.project(List.of(), habits, factors);

        assertThat(weights).extracting(ProfileWeightView::factorCode)
                .containsExactly("CATEGORY_PREF", "PRICE");
        assertThat(weights).extracting(ProfileWeightView::factorCode)
                .doesNotContain("PRICE_BAND", "TIME_WINDOW", "TRACE", "CREDIT");
    }

    @Test
    @DisplayName("R5 内部读响应与权重视图没有任何价格类字段（权重只进排序不进定价）")
    void internalViewsCarryNoPricingFields() {
        List<String> violations = new ArrayList<>();
        for (Class<?> type : List.of(InternalProfileView.class, ProfileWeightView.class)) {
            for (String fieldName : fieldNames(type)) {
                if (PRICING_FIELD.matcher(fieldName).matches()) {
                    violations.add(type.getSimpleName() + "." + fieldName);
                }
            }
        }

        assertThat(violations)
                .as("习惯权重不得携带价格信号（价格由 PROD 定价口径唯一提供）")
                .isEmpty();
    }

    // ------------------------------------------------------------------ 夹具

    private static ProfileWeightView tag(String dimension) {
        return new ProfileWeightView(dimension, ProfileViewAssembler.NEUTRAL_WEIGHT,
                InternalWeightProjection.SOURCE_PROFILE_TAG, null, null,
                ProfileViewAssembler.WEIGHT_EVIDENCE_PREFIX + dimension);
    }

    private static ProfileHabit habit(String status, String habitType, String topicKey, String weight,
                                      String confidence, int sampleCount, String evidence) {
        ProfileHabit habit = new ProfileHabit();
        habit.setHabitId("hab_" + habitType.toLowerCase(java.util.Locale.ROOT));
        habit.setAccountId(20260825001L);
        habit.setHabitType(habitType);
        habit.setTopicKey(topicKey);
        habit.setWeight(new BigDecimal(weight));
        habit.setConfidence(confidence == null ? null : new BigDecimal(confidence));
        habit.setSampleCount(sampleCount);
        habit.setSampleSource("BEHAVIOR");
        habit.setEvidence(evidence);
        habit.setStatus(status);
        return habit;
    }

    private static ProfileHabitFactor factor(String status, String factorCode, String weight,
                                             String confidence, int sampleCount, String evidence) {
        ProfileHabitFactor factor = new ProfileHabitFactor();
        factor.setFactorId("fac_" + factorCode.toLowerCase(java.util.Locale.ROOT));
        factor.setAccountId(20260825001L);
        factor.setFactorCode(factorCode);
        factor.setWeight(new BigDecimal(weight));
        factor.setConfidence(confidence == null ? null : new BigDecimal(confidence));
        factor.setSampleCount(sampleCount);
        factor.setEvidence(evidence);
        factor.setStatus(status);
        return factor;
    }

    /** 递归收集视图类型（含嵌套 vo 记录组件）的字段名。 */
    private static Set<String> fieldNames(Class<?> root) {
        Set<String> names = new LinkedHashSet<>();
        collect(root, names, new LinkedHashSet<>());
        return names;
    }

    private static void collect(Class<?> type, Set<String> names, Set<Class<?>> visited) {
        if (type == null || !visited.add(type) || !type.getName().startsWith("com.msz.profile.pojo")) {
            return;
        }
        if (type.isRecord()) {
            for (var component : type.getRecordComponents()) {
                names.add(component.getName());
                collect(component.getType(), names, visited);
            }
            return;
        }
        for (Field field : type.getDeclaredFields()) {
            names.add(field.getName());
            collect(field.getType(), names, visited);
        }
    }
}