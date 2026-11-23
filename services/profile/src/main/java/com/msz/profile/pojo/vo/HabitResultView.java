package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 查看本人习惯与购买影响因素的视图（{@code GET /profile/me/habits} 的 {@code Envelope.data}，
 * 契约 {@code HabitResult}）。
 *
 * <p><b>字段与契约逐一对应（R1）</b>：{@code habits} / {@code factors} / {@code personalized} /
 * {@code sampleSource} / {@code updatedAt}，不额外返回契约未声明的字段（尤其不含价格 / 金额，
 * spec「习惯权重只进排序不进定价」）。</p>
 *
 * <ul>
 *   <li>{@code habits} / {@code factors}：可见结论（排除 {@code DELETED}；关闭个性化后仍返回上次结论）；</li>
 *   <li>{@code personalized}：是否个性化——{@code auth_status=DISABLED} 或画像已删除时为 {@code false}
 *       （关闭个性化后保留上次结论、已停止重算，design D8）；未成年人恒 {@code false}；</li>
 *   <li>{@code sampleSource}：样本来源诚信标记。M1 无交易样本，恒 {@code BEHAVIOR}；没有习惯行时
 *       也如实给 {@code BEHAVIOR}（不标 {@code PURCHASE}，spec「无交易期样本来源如实标注」）；</li>
 *   <li>{@code updatedAt}：最近一次重算时间（可见行 {@code updated_at} 的最大值，ISO-8601 UTC 文本；
 *       无可见习惯与因素时为 {@code null}）。</li>
 * </ul>
 *
 * @param habits       习惯结论（六类；无数据为空列表）
 * @param factors      购买影响因素权重（十类因素码；无数据为空列表）
 * @param personalized 是否个性化
 * @param sampleSource 样本来源（{@code BEHAVIOR} / {@code PURCHASE} / {@code MIXED}）
 * @param updatedAt    最近一次重算时间（ISO-8601 UTC 文本；无数据为 {@code null}）
 */
public record HabitResultView(
        List<HabitItemView> habits,
        List<HabitFactorView> factors,
        boolean personalized,
        String sampleSource,
        String updatedAt) {
}