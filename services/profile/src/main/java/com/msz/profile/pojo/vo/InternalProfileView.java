package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 内部读契约的响应视图（{@code GET|POST /profile/internal/profile} 的 {@code Envelope.data}，
 * 任务 6.1 / 6.2；design D4「一个路径，两个方法」）。
 *
 * <p><b>字段口径（camelCase，与 {@code openapi.yaml} 内部附录逐字段对齐）</b></p>
 * <ul>
 *   <li>{@code minorFlag}：未成年人标识。首版<b>恒 {@code false}</b>（design D8 / 父 agent 裁决 R3：
 *       ACC 内部实名没有出生日期，不臆造年龄，不改 ACC 契约）；</li>
 *   <li>{@code ageBand}：年龄段。首版<b>恒 {@code null}</b>（未知，消费方按「未知从严」只对敏感品类
 *       加严）；不为「实名信息不足」报错；</li>
 *   <li>{@code weights}：画像权重列表，上限 20 条、按 {@code weight} 降序；空画像 / 已删除 / 关闭
 *       个性化 → 空数组（不是 {@code null}，更不是 4xx/5xx）；</li>
 *   <li>{@code personalized}：是否开启个性化，{@code (auth_status=ENABLED && status=ACTIVE &&
 *       weights 非空)}（父 agent 裁决 R4）；关闭/删除后恒 {@code false}。</li>
 * </ul>
 *
 * <p><b>只用于 POST</b>：{@code openapi.yaml} 内部附录的 GET 响应只有 {@code minorFlag} +
 * {@code ageBand}（见 {@link InternalMinorView}），四项齐全是 POST 的形状；GET 多返回字段既无
 * 消费方、也会让「逐字段比对附录」失真，故不共用本视图。</p>
 *
 * <p>本视图不含账户标识、不含标签明文、不含密文。</p>
 *
 * @param minorFlag    未成年人标识（首版恒 false）
 * @param ageBand      年龄段（首版恒 null，未知）
 * @param weights      画像权重列表（可为空列表，永不为 null）
 * @param personalized 是否开启个性化（关闭/删除/无权重时为 false）
 */
public record InternalProfileView(
        boolean minorFlag,
        String ageBand,
        List<ProfileWeightView> weights,
        boolean personalized) {
}