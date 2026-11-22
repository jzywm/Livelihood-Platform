package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 查看本人画像的视图（{@code GET /profile/me} 的 {@code Envelope.data}）。
 *
 * <p><b>字段口径</b></p>
 * <ul>
 *   <li>{@code tags}：维度标签（脱敏输出，密文形态绝不回显，见 {@link ProfileTagView}）；</li>
 *   <li>{@code sources}：六类数据源与授权状态（恒六行，见 {@link ProfileSourceView}）；</li>
 *   <li>{@code authStatus}：个性化开关，{@code profile.auth_status=ENABLED/DISABLED} 原样输出
 *       （design D5；关闭后推荐回退通用规则）；</li>
 *   <li>{@code interests} / {@code occupation} / {@code city}：<b>主动完善的自述内容</b>（明文、
 *       非密文、不做标签映射）。spec Scenario「修改主动完善后立即可查」要求再次查看能取到修改后的
 *       自述，而当前 {@code openapi.yaml} 的 {@code ProfileMeResult} 尚未登记这三个字段——已按 spec
 *       实现并由父侧同步契约（见交付的 DEVIATION）；</li>
 *   <li>{@code updatedAt}：最近更新时间（ISO-8601 UTC 文本，形如 {@code 2026-09-01T10:00:00Z}，
 *       与契约 {@code format: date-time} 的示例同形；画像不存在时为 {@code null}，前端按「尚无画像」
 *       展示）。</li>
 * </ul>
 *
 * <p>本视图不含 {@code accountId} 等任何他人标识；也不含 {@code tags} 的密文原文。</p>
 *
 * @param tags       脱敏后的维度标签（可能为空列表）
 * @param sources    六类来源与授权状态（固定六行）
 * @param authStatus 个性化开关（ENABLED / DISABLED）
 * @param interests  兴趣自述（可能为空列表）
 * @param occupation 职业自述（未填写为 {@code null}）
 * @param city       城市（未填写为 {@code null}）
 * @param updatedAt  最近更新时间（ISO-8601 UTC 文本；画像不存在为 {@code null}）
 */
public record ProfileMeView(
        List<ProfileTagView> tags,
        List<ProfileSourceView> sources,
        String authStatus,
        List<String> interests,
        String occupation,
        String city,
        String updatedAt) {
}