package com.msz.profile.application.profile;

import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.model.HabitStatus;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.HabitEvidenceView;
import com.msz.profile.pojo.vo.HabitFactorView;
import com.msz.profile.pojo.vo.HabitItemView;
import com.msz.profile.pojo.vo.HabitResultView;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 习惯与因素实体 → 视图装配（{@code GET /profile/me/habits} 的唯一出口，任务 4.1）。
 *
 * <p><b>三条硬约束</b></p>
 * <ul>
 *   <li><b>不出 {@code DELETED}</b>（R3）：清除习惯或删除画像后列表必须为空，因此这里再做一次
 *       状态过滤——即使 Mapper/替身把 {@code DELETED} 行带上来，也不会出现在响应里；</li>
 *   <li><b>不出契约未声明的字段</b>（R1）：只装配 {@code HabitItem} / {@code HabitFactor} 的字段，
 *       库内的 {@code status} / {@code deleted_at} / {@code cleanup_deadline} / {@code account_id}
 *       一律不外泄；<b>不含任何价格 / 金额字段</b>（spec「习惯权重只进排序不进定价」）；</li>
 *   <li><b>不臆造值</b>：{@code topicLabel} 库内无此列 → {@code null}（不拿 {@code topicKey} 冒充）；
 *       {@code subjectType} 库内无此列 → {@code null}；{@code sampleSource} 缺失时按 M1 口径
 *       {@code BEHAVIOR}（不标 {@code PURCHASE}）。</li>
 * </ul>
 *
 * <p><b>列损坏明确失败</b>：{@code weight} / {@code confidence} 为 {@code null}（库内 NOT NULL）或
 * {@code evidence} 不是合法 JSON 时抛 5001，不静默补 0 或丢弃证据（与 {@code ProfileViewAssembler}
 * 对 {@code tags} 的损坏口径一致）。</p>
 *
 * <p>纯静态装配，不查库、不写库、无实例状态。</p>
 */
final class HabitViewAssembler {

    /** M1 无交易样本时的来源诚信标记（spec「无交易期样本来源如实标注」）。 */
    static final String SAMPLE_SOURCE_DEFAULT = "BEHAVIOR";

    private HabitViewAssembler() {
    }

    /**
     * 装配习惯四权查看视图。
     *
     * @param habits       库内习惯行（可含 {@code DELETED}，本方法过滤；可空）
     * @param factors      库内因素行（同上）
     * @param personalized 是否个性化（由调用方按画像状态判定；未成年人 / 关闭 / 删除时为 {@code false}）
     * @return 契约视图 {@link HabitResultView}
     * @throws ProfileBusinessException {@code weight} / {@code confidence} 缺失或证据列损坏（5001）
     */
    static HabitResultView assemble(List<ProfileHabit> habits, List<ProfileHabitFactor> factors,
                                    boolean personalized) {
        List<ProfileHabit> visibleHabits = visibleHabits(habits);
        List<ProfileHabitFactor> visibleFactors = visibleFactors(factors);

        List<HabitItemView> habitViews = new ArrayList<>(visibleHabits.size());
        LocalDateTime latest = null;
        for (ProfileHabit habit : visibleHabits) {
            habitViews.add(new HabitItemView(
                    habit.getHabitId(),
                    habit.getHabitType(),
                    habit.getTopicKey(),
                    null,
                    weightOf(habit.getWeight()),
                    weightOf(habit.getConfidence()),
                    habit.getSampleCount(),
                    trimToNull(habit.getSampleSource()) == null
                            ? SAMPLE_SOURCE_DEFAULT : habit.getSampleSource().trim(),
                    evidenceViews(habit.getEvidence()),
                    ProfileViewAssembler.utcText(habit.getLastSeenAt())));
            latest = max(latest, habit.getUpdatedAt());
        }

        List<HabitFactorView> factorViews = new ArrayList<>(visibleFactors.size());
        for (ProfileHabitFactor factor : visibleFactors) {
            factorViews.add(new HabitFactorView(
                    factor.getFactorId(),
                    factor.getFactorCode(),
                    weightOf(factor.getWeight()),
                    weightOf(factor.getConfidence()),
                    factor.getSampleCount(),
                    evidenceViews(factor.getEvidence()),
                    ProfileViewAssembler.utcText(factor.getLastEvidenceAt())));
            latest = max(latest, factor.getUpdatedAt());
        }

        return new HabitResultView(
                List.copyOf(habitViews),
                List.copyOf(factorViews),
                personalized,
                sampleSourceOf(visibleHabits),
                ProfileViewAssembler.utcText(latest));
    }

    /** 只看未删除的习惯行（{@code status} 为 {@code null} 的历史数据按可写态处理，不误删）。 */
    private static List<ProfileHabit> visibleHabits(List<ProfileHabit> habits) {
        if (habits == null || habits.isEmpty()) {
            return List.of();
        }
        List<ProfileHabit> visible = new ArrayList<>(habits.size());
        for (ProfileHabit habit : habits) {
            if (habit != null && !HabitStatus.DELETED.name().equals(habit.getStatus())) {
                visible.add(habit);
            }
        }
        return List.copyOf(visible);
    }

    /** 只看未删除的因素行（口径同上）。 */
    private static List<ProfileHabitFactor> visibleFactors(List<ProfileHabitFactor> factors) {
        if (factors == null || factors.isEmpty()) {
            return List.of();
        }
        List<ProfileHabitFactor> visible = new ArrayList<>(factors.size());
        for (ProfileHabitFactor factor : factors) {
            if (factor != null && !HabitStatus.DELETED.name().equals(factor.getStatus())) {
                visible.add(factor);
            }
        }
        return List.copyOf(visible);
    }

    /** 样本来源：取可见习惯行如实标注的来源；无习惯行时按 M1 口径 {@code BEHAVIOR}。 */
    private static String sampleSourceOf(List<ProfileHabit> visibleHabits) {
        for (ProfileHabit habit : visibleHabits) {
            String sampleSource = trimToNull(habit.getSampleSource());
            if (sampleSource != null) {
                return sampleSource;
            }
        }
        return SAMPLE_SOURCE_DEFAULT;
    }

    /** 权重列 → 契约 {@code number}；库内 NOT NULL，缺失即列损坏（5001），不以 0 冒充。 */
    private static double weightOf(java.math.BigDecimal value) {
        if (value == null) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "习惯权重列缺失（weight / confidence）");
        }
        return value.doubleValue();
    }

    /** 证据 JSON → 视图（无可解释内容时返回空列表，不伪造证据）。 */
    private static List<HabitEvidenceView> evidenceViews(String evidenceJson) {
        List<HabitEvidenceItem> items = HabitJson.evidenceItems(evidenceJson);
        if (items.isEmpty()) {
            return List.of();
        }
        List<HabitEvidenceView> views = new ArrayList<>(items.size());
        for (HabitEvidenceItem item : items) {
            views.add(new HabitEvidenceView(item.summary(), item.occurredAt(), null));
        }
        return List.copyOf(views);
    }

    private static LocalDateTime max(LocalDateTime current, LocalDateTime candidate) {
        if (candidate == null) {
            return current;
        }
        return current == null || candidate.isAfter(current) ? candidate : current;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}