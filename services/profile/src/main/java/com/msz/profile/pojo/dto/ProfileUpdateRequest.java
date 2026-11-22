package com.msz.profile.pojo.dto;

import java.util.List;

/**
 * 主动完善画像的入参（{@code PUT /profile/me} 请求体，对齐 {@code openapi.yaml} 的
 * {@code ProfileUpdateRequest}：兴趣 / 职业 / 城市三项 + 可选个性化开关）。
 *
 * <p><b>字段语义</b></p>
 * <ul>
 *   <li>{@code interests}：兴趣 / 偏好自述数组；{@code null} = 本次不修改，空数组 = 清空；</li>
 *   <li>{@code occupation}：职业自述（契约 {@code maxLength: 50}）；{@code null} 或空白 = 本次不修改；</li>
 *   <li>{@code city}：城市（契约 {@code maxLength: 50}）；{@code null} 或空白 = 本次不修改；</li>
 *   <li>{@code personalized}：个性化开关（<b>可选</b>，spec「关闭或重新开启个性化」）；
 *       {@code false} → {@code auth_status=DISABLED} + {@code OPT_OUT} 审计；{@code true} →
 *       {@code auth_status=ENABLED} + {@code UPDATE} 审计；{@code null}（缺省）= 状态不变。
 *       与前三项可同时提交，同一事务内生效。</li>
 * </ul>
 *
 * <p><b>契约外字段</b>：请求体不定义 {@code accountId} 等身份字段——身份唯一来自网关注入的
 * {@code X-User-Id}；越权自检用 query 参数（见 {@code ProfileMeController}）。请求体里的未知字段由
 * Spring 的 Jackson 默认设置忽略（不落库、不参与判定）。{@code personalized} 由 openapi 侧同步登记。</p>
 *
 * <p>{@code *Request} 后缀是 07 号 G-10 对 {@code @RequestBody} 参数的强制命名口径。</p>
 *
 * @param interests   兴趣自述（可选）
 * @param occupation  职业自述（可选，≤50 字符）
 * @param city        城市（可选，≤50 字符）
 * @param personalized 个性化开关（可选；{@code null} = 不改变）
 */
public record ProfileUpdateRequest(List<String> interests, String occupation, String city,
                                   Boolean personalized) {
}