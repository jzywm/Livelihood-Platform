package com.msz.profile.pojo.vo;

/**
 * 内部读契约的一条权重（{@code x-external-interfaces} 的 {@code weights[]} 元素，任务 6.1 / 6.2 / 5.1）。
 *
 * <p><b>六字段齐全且 camelCase</b>（{@code services/profile/docs/openapi.yaml} 内部附录的
 * {@code required} 六项；C-14 逐字段表）：{@code factorCode} / {@code weight} / {@code source} /
 * {@code confidence} / {@code sampleSize} / <b>{@code evidence}（字符串）</b>。</p>
 *
 * <p><b>权重来源（任务 5.1；design D6；父 agent 裁决 R1 / R2）</b>：三类来源合并后按 {@code weight}
 * 降序、总数上限 20 条——{@code PROFILE_TAG}（授权过滤后的画像标签中性权重）、{@code HABIT}
 * （{@code profile_habit} 的 {@code ACTIVE} 行）与 {@code HABIT_FACTOR}
 * （{@code profile_habit_factor} 的 {@code ACTIVE} 行）；消费方按 {@code source} 区分来源，
 * 不得把不同来源的权重重复叠加（spec「内部权重来源扩展」）。投影规则只在
 * {@code InternalWeightProjection} 一处实现。</p>
 *
 * <p><b>如实示弱</b>：样本与置信度未知时 {@code confidence} / {@code sampleSize} 输出 {@code null}
 * （JSON 键存在、值为 null），不编造 0 或 1；{@code evidence} 是可解释证据摘要（字符串），
 * 不含对话原文与个人信息。</p>
 *
 * <p><b>只进排序不进定价</b>：本视图只有权重与证据，<b>不含任何价格 / 金额字段</b>
 * （spec「习惯权重只进排序不进定价」，R-07 不杀熟）。</p>
 *
 * @param factorCode 权重码（画像标签维度名 / 习惯类型六类之一 / 影响因素十类之一，design D5）
 * @param weight     叠加系数（1 = 中性，不改变 ASSIST 规则排序的相对次序）
 * @param source     权重来源枚举（{@code PROFILE_TAG} / {@code HABIT} / {@code HABIT_FACTOR}）
 * @param confidence 置信度 0~1（无样本时 {@code null}，不编造）
 * @param sampleSize 样本量（无样本时 {@code null}，不编造 0）
 * @param evidence   可解释证据摘要（<b>字符串</b>，不含对话原文与个人信息）
 */
public record ProfileWeightView(
        String factorCode,
        double weight,
        String source,
        Double confidence,
        Integer sampleSize,
        String evidence) {
}