package com.msz.profile.pojo.vo;

/**
 * 内部读契约之一的响应视图（{@code GET /profile/internal/profile} 的 {@code Envelope.data}，
 * 任务 6.1；design D4「GET → { minorFlag, ageBand }」）。
 *
 * <p><b>只有两个字段</b>：{@code openapi.yaml} 内部附录的 GET 响应 {@code required} 就是
 * {@code [minorFlag, ageBand]}，C-14 也写明 GET「只取 {@code {minorFlag, ageBand}}」——权重与开关
 * 只由同路径的 POST 返回（{@link InternalProfileView}）。GET 是 ASSIST 的 {@code minor_profile}
 * 取数入口，多返回字段既无消费方、也会让契约逐字段比对失真。</p>
 *
 * <p><b>首版恒为未知</b>（design D8 / 父 agent 裁决 R3）：ACC 内部实名没有出生日期，
 * {@code minorFlag=false}、{@code ageBand=null}，不臆造年龄、不改 ACC 契约；
 * 无画像 / 已删除 / 关闭个性化同样返回这两个值并保持 {@code 200}，不返回 4xx/5xx。</p>
 *
 * @param minorFlag 未成年人标识（首版恒 false）
 * @param ageBand   年龄段（首版恒 null，消费方按「未知从严」处理）
 */
public record InternalMinorView(boolean minorFlag, String ageBand) {
}