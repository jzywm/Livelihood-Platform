package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 个性化信息推荐的响应视图（{@code GET /profile/feeds} 的 {@code Envelope.data}）。
 *
 * <p>字段严格取 {@code openapi.yaml} 的 {@code FeedResult}：必填 {@code list} / {@code total} /
 * {@code page} / {@code pageSize} / {@code personalized}。分页参数与夹紧口径由平台
 * {@code PageResult} 统一归一（超上限按上限返回，不报错、不超量），本视图只承载归一后的值。</p>
 *
 * <p>{@code personalized} <b>如实</b>反映本次是否用了画像：个性化关闭、画像已删除、无任何可用画像权重
 * 或未成年守卫生效时为 {@code false}，此时返回角色通用信息流（spec「关闭个性化返回通用信息流」）。</p>
 *
 * @param list         当前页信息流
 * @param total        模板总量（未分页前的条数）
 * @param page         归一后的页码（1 起始）
 * @param pageSize     归一后的每页条数（已夹紧到平台上限）
 * @param personalized 是否使用了个性化画像权重
 */
public record FeedView(
        List<FeedItemView> list,
        long total,
        int page,
        int pageSize,
        boolean personalized) {
}