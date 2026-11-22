package com.msz.profile.pojo.dto;

/**
 * 数据源授权切换的入参（{@code PUT /profile/auth} 请求体，逐字对齐 {@code openapi.yaml} 的
 * {@code AuthUpdateRequest}：必填 {@code source} 与 {@code authorized}）。
 *
 * <p><b>字段语义</b></p>
 * <ul>
 *   <li>{@code source}：数据源类型。<b>契约声明该字段的枚举只有 {@code RESUME} / {@code BEHAVIOR} /
 *       {@code REVIEW}</b>（可撤回的三类）；{@code er.md} §6.2 的六类里 {@code REALNAME}（按注册协议）、
 *       {@code PURCHASE}（按交易协议）、{@code MANUAL}（主动完善）不在此处切换。本字段用 {@code String}
 *       承载而不是 Java 枚举：这样"实名/购买/主动完善"能落到应用层给出「不可在此处切换」的业务错误
 *       （spec Scenario「不可撤回的数据源被拒绝切换」），而不是被框架的枚举反序列化提前拒绝成通用
 *       格式错误。</li>
 *   <li>{@code authorized}：{@code true} 授权 / {@code false} 撤回。用包装类型而不是 {@code boolean}：
 *       缺字段必须判为 1001（参数缺失），不能被静默当成 {@code false} 而误撤回授权。</li>
 * </ul>
 *
 * <p>{@code *Request} 后缀是 07 号 G-10 对 {@code @RequestBody} 参数的命名口径（C-3 放宽为
 * {@code Body|Request}）。</p>
 *
 * @param source     数据源类型（六类枚举名之一；本端点只有三类可切换）
 * @param authorized 授权状态（true 授权 / false 撤回）
 */
public record AuthUpdateRequest(String source, Boolean authorized) {
}