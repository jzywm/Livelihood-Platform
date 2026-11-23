package com.msz.profile.application.profile;

import com.msz.profile.domain.model.HabitStatus;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.ProfileWeightView;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 内部读 {@code weights[]} 的三源投影（任务 5.1；design <b>D6</b>；父 agent 裁决 R1 / R2 / R4）。
 *
 * <p><b>三源合并、不按来源分组的唯一实现点</b>：{@code PROFILE_TAG}（授权过滤后的画像标签中性权重，
 * 由 {@link ProfileViewAssembler#authorizedWeights} 提供）+ {@code HABIT}（{@code profile_habit} 的
 * {@code ACTIVE} 行）+ {@code HABIT_FACTOR}（{@code profile_habit_factor} 的 {@code ACTIVE} 行），
 * 合并后按 {@code weight} <b>降序</b>、总数<b>上限 20 条</b>（R1 / D6）。</p>
 *
 * <p><b>不重复叠加同一 {@code factorCode}</b>（R1）：同一来源内出现同码时只保留<b>权重最大</b>的一条
 * （等权重保留先出现者），因此消费方拿不到两条同码权重去叠乘。三个来源各自独立成条——
 * 即使两个来源恰好给出同一个码，也不合并、不求和：spec「三类来源同时返回」要求消费方
 * 按 {@code source} 自行去重（D6）。</p>
 *
 * <p><b>字段映射照契约</b>（R2）：{@code confidence} 取行内置信度、{@code sampleSize} 取
 * {@code sample_count}，<b>无值时给 {@code null}</b>，绝不编造 0 / 1；{@code evidence} 必须是
 * <b>字符串</b>——把库内结构化证据压成一句可读摘要（最多 3 条 AICORE 证据的 {@code summary}），
 * 不含对话原文与个人信息。</p>
 *
 * <p><b>只取 {@code ACTIVE}</b>（R4 纵深防御）：{@code DISABLED}（关闭个性化停用）与 {@code DELETED}
 * （清除习惯 / 删除画像）的行即使被 Mapper 带上来也不会进入投影——关闭个性化另由
 * {@link PersonalizationPolicy} 在入口整体兜住（R3）。</p>
 *
 * <p><b>不做定价</b>：本类只搬运权重与证据，不存在任何价格 / 金额字段或计算
 * （spec「习惯权重只进排序不进定价」，R-07 不杀熟）。</p>
 *
 * <p>纯静态投影，不查库、不写库、无实例状态。</p>
 */
final class InternalWeightProjection {

    /** 来源枚举之一：画像标签（内部读契约 {@code source} 三枚举，与 {@link ProfileWeightView} 一致）。 */
    static final String SOURCE_PROFILE_TAG = ProfileViewAssembler.WEIGHT_SOURCE_PROFILE_TAG;

    /** 来源枚举之二：习惯结论（{@code profile_habit}，design D6）。 */
    static final String SOURCE_HABIT = "HABIT";

    /** 来源枚举之三：购买影响因素（{@code profile_habit_factor}，design D6）。 */
    static final String SOURCE_HABIT_FACTOR = "HABIT_FACTOR";

    /** 契约上限：{@code weights} 最多 20 条（openapi 内部附录 / design D6）。 */
    static final int MAX_WEIGHTS = 20;

    /** 证据摘要最多拼接的条数（与 {@code er.md} §6.6「典型证据 1~3 条」一致）。 */
    static final int MAX_EVIDENCE_ITEMS = 3;

    /** 多条证据摘要的连接符（可读、可复现）。 */
    static final String EVIDENCE_SEPARATOR = "；";

    /** 习惯证据缺失时的兜底摘要前缀（陈述结论事实，不伪造证据）。 */
    static final String HABIT_SUMMARY_PREFIX = "习惯结论：";

    /** 习惯类型与主题键之间的分隔符（主题键进摘要，供消费方在理由里展示具体品类）。 */
    static final String HABIT_SUMMARY_SEPARATOR = " · ";

    /** 因素证据缺失时的兜底摘要前缀（同上）。 */
    static final String FACTOR_SUMMARY_PREFIX = "购买影响因素：";

    private InternalWeightProjection() {
    }

    /**
     * 三源合并投影：降序排序 + 上限截断（截断掉的是<b>权重最小</b>的条目）。
     *
     * @param tagWeights 已按实时授权过滤的画像标签权重（可空；调用方已保证 {@code tags} 授权过滤）
     * @param habits     该账户 {@code ACTIVE} 的习惯行（可空）
     * @param factors    该账户 {@code ACTIVE} 的因素行（可空）
     * @return 不可变权重列表（永不为 null；全空输入返回空列表）
     * @throws com.msz.profile.domain.support.ProfileBusinessException 证据列损坏（5001，与四权查看同口径）
     */
    static List<ProfileWeightView> project(List<ProfileWeightView> tagWeights,
                                           List<ProfileHabit> habits,
                                           List<ProfileHabitFactor> factors) {
        // 键 = 来源 + 码：同来源同码只留一条（权重最大），不同来源永不合并（D6）
        Map<String, ProfileWeightView> byKey = new LinkedHashMap<>();
        collect(byKey, tagWeights, SOURCE_PROFILE_TAG);
        collectHabits(byKey, habits);
        collectFactors(byKey, factors);

        List<ProfileWeightView> merged = new ArrayList<>(byKey.values());
        // 契约：按 weight 降序；稳定排序保证同权重时输出可复现，截断永远先砍最小权重
        merged.sort(Comparator.comparingDouble(ProfileWeightView::weight).reversed());
        if (merged.size() > MAX_WEIGHTS) {
            merged = new ArrayList<>(merged.subList(0, MAX_WEIGHTS));
        }
        return List.copyOf(merged);
    }

    /** 收集既有权重（画像标签）：同来源同码保留权重最大者。 */
    private static void collect(Map<String, ProfileWeightView> byKey,
                                List<ProfileWeightView> weights, String source) {
        if (weights == null || weights.isEmpty()) {
            return;
        }
        for (ProfileWeightView weight : weights) {
            if (weight == null) {
                continue;
            }
            String factorCode = trimToNull(weight.factorCode());
            if (factorCode == null) {
                continue;
            }
            keepHeaviest(byKey, source, factorCode, weight);
        }
    }

    /** 收集习惯行（{@code ACTIVE} 且权重可读）；{@code factorCode} 取习惯类型（六类码表）。 */
    private static void collectHabits(Map<String, ProfileWeightView> byKey, List<ProfileHabit> habits) {
        if (habits == null || habits.isEmpty()) {
            return;
        }
        for (ProfileHabit habit : habits) {
            if (habit == null || !isActive(habit.getStatus())) {
                // R4：DISABLED（关闭个性化）/ DELETED（清除或删除画像）不进投影
                continue;
            }
            String habitType = trimToNull(habit.getHabitType());
            Double weight = toDouble(habit.getWeight());
            if (habitType == null || weight == null) {
                // 列损坏（库内 NOT NULL）：跳过而不是补 0 / 1，也不让整条内部读失败
                continue;
            }
            keepHeaviest(byKey, SOURCE_HABIT, habitType, new ProfileWeightView(
                    habitType, weight, SOURCE_HABIT,
                    toDouble(habit.getConfidence()),
                    sampleSizeOf(habit.getSampleCount()),
                    habitEvidence(habit)));
        }
    }

    /** 收集因素行（{@code ACTIVE} 且权重可读）；{@code factorCode} 为十类因素码。 */
    private static void collectFactors(Map<String, ProfileWeightView> byKey,
                                       List<ProfileHabitFactor> factors) {
        if (factors == null || factors.isEmpty()) {
            return;
        }
        for (ProfileHabitFactor factor : factors) {
            if (factor == null || !isActive(factor.getStatus())) {
                continue;
            }
            String factorCode = trimToNull(factor.getFactorCode());
            Double weight = toDouble(factor.getWeight());
            if (factorCode == null || weight == null) {
                continue;
            }
            keepHeaviest(byKey, SOURCE_HABIT_FACTOR, factorCode, new ProfileWeightView(
                    factorCode, weight, SOURCE_HABIT_FACTOR,
                    toDouble(factor.getConfidence()),
                    sampleSizeOf(factor.getSampleCount()),
                    factorEvidence(factorCode, factor.getEvidence())));
        }
    }

    /** 同来源同码只保留权重最大的条目（等权重保留先出现者，输出稳定可复现）。 */
    private static void keepHeaviest(Map<String, ProfileWeightView> byKey, String source,
                                     String factorCode, ProfileWeightView candidate) {
        byKey.merge(source + '\u0000' + factorCode, candidate,
                (existing, incoming) -> incoming.weight() > existing.weight() ? incoming : existing);
    }

    /** {@code status} 是否生效态（{@code ACTIVE}；{@code null} 视为历史可写态，不算停用）。 */
    private static boolean isActive(String status) {
        return status == null || HabitStatus.ACTIVE.name().equals(status);
    }

    /** 习惯证据摘要：最多 3 条 AICORE 证据的 {@code summary}；无证据时陈述结论事实（不伪造）。 */
    private static String habitEvidence(ProfileHabit habit) {
        String summaries = summariesOf(habit.getEvidence());
        if (summaries != null) {
            return summaries;
        }
        String habitType = trimToNull(habit.getHabitType());
        StringBuilder text = new StringBuilder(HABIT_SUMMARY_PREFIX)
                .append(habitType == null ? "" : habitType);
        String topicKey = trimToNull(habit.getTopicKey());
        if (topicKey != null) {
            text.append(HABIT_SUMMARY_SEPARATOR).append(topicKey);
        }
        return text.toString();
    }

    /** 因素证据摘要：同上；无证据时陈述因素码事实。 */
    private static String factorEvidence(String factorCode, String evidenceJson) {
        String summaries = summariesOf(evidenceJson);
        return summaries != null ? summaries : FACTOR_SUMMARY_PREFIX + factorCode;
    }

    /**
     * 结构化证据 JSON → 一句可读摘要（{@code summary} 之间用「；」连接，最多 3 条）。
     *
     * @param evidenceJson {@code evidence} 列（可空）
     * @return 摘要字符串；无可用摘要时 {@code null}
     * @throws com.msz.profile.domain.support.ProfileBusinessException 列损坏（5001，与四权查看同口径）
     */
    private static String summariesOf(String evidenceJson) {
        List<HabitEvidenceItem> items = HabitJson.evidenceItems(evidenceJson);
        StringBuilder text = new StringBuilder();
        int appended = 0;
        for (HabitEvidenceItem item : items) {
            String summary = item == null ? null : trimToNull(item.summary());
            if (summary == null) {
                continue;
            }
            if (appended > 0) {
                text.append(EVIDENCE_SEPARATOR);
            }
            text.append(summary);
            appended++;
            if (appended >= MAX_EVIDENCE_ITEMS) {
                break;
            }
        }
        return appended == 0 ? null : text.toString();
    }

    /** 十进制权重 → {@code double}（{@code null} 透传，不编造中性值）。 */
    private static Double toDouble(BigDecimal value) {
        return value == null ? null : value.doubleValue();
    }

    /** 样本量：{@code sample_count > 0} 才如实给出，否则 {@code null}（契约「无样本时为 null，不编造 0」）。 */
    private static Integer sampleSizeOf(int sampleCount) {
        return sampleCount > 0 ? sampleCount : null;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}