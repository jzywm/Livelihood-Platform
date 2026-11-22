package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 个性化使用引导的响应视图（{@code GET /profile/guidance} 的 {@code Envelope.data}）。
 *
 * <p>字段严格取 {@code openapi.yaml} 的 {@code GuidanceResult}：必填 {@code items} /
 * {@code personalized}。<b>契约未给该端点分页参数</b>（无 {@code page}/{@code pageSize}，
 * 响应也无 {@code total}/{@code page}/{@code pageSize}），所以本视图不分页，也不自拟分页字段；
 * 引导条目数量由代码内模板固定且远小于平台分页上限（见交付的 NEEDS）。</p>
 *
 * <p>{@code personalized} 与 {@code FeedView.personalized} 同口径：如实反映是否用了画像权重。</p>
 *
 * @param items        引导条目（按「角色 + 画像权重」排序）
 * @param personalized 是否使用了个性化画像权重
 */
public record GuidanceView(List<GuidanceItemView> items, boolean personalized) {
}