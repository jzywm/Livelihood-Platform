package com.msz.profile.pojo.vo;

/**
 * 内部读契约的一条权重（{@code x-external-interfaces} 的 {@code weights[]} 元素，任务 6.1 / 6.2）。
 *
 * <p><b>六字段齐全且 camelCase</b>（{@code services/profile/docs/openapi.yaml} 内部附录的
 * {@code required} 六项；C-14 逐字段表）：{@code factorCode} / {@code weight} / {@code source} /
 * {@code confidence} / {@code sampleSize} / <b>{@code evidence}（字符串）</b>。</p>
 *
 * <p><b>本变更的权重来源（父 agent 裁决 R1）</b>：不做行为/习惯计算（P2），只从 {@code profile.tags}
 * 派生——每个标签维度一条中性权重（{@code weight=1.0}、{@code source=PROFILE_TAG}），
 * <b>不臆造分数、不做人格推断</b>。样本与置信度未知时<b>如实示弱</b>：{@code confidence} /
 * {@code sampleSize} 输出 {@code null}（JSON 键存在、值为 null），不编造 0 或 1。</p>
 *
 * @param factorCode 权重码（本变更为标签维度名，如「品类偏好」）
 * @param weight     叠加系数（1 = 中性，不改变 ASSIST 规则排序的相对次序）
 * @param source     权重来源枚举（本变更为 {@code PROFILE_TAG}）
 * @param confidence 置信度 0~1（本变更无样本，恒 {@code null}）
 * @param sampleSize 样本量（本变更无样本，恒 {@code null}）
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