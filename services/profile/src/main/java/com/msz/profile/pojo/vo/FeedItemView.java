package com.msz.profile.pojo.vo;

/**
 * 一条个性化信息推荐视图（{@code FeedResult.list[]}，契约 {@code openapi.yaml} 的 {@code FeedItem}：
 * 必填 {@code feedId} / {@code type} / {@code title}）。
 *
 * <p><b>字段口径</b></p>
 * <ul>
 *   <li>{@code feedId}：信息条目标识（代码内模板的稳定常量，design D6「代码内模板，不新建表」）；</li>
 *   <li>{@code type}：信息类型，取值来自契约枚举 {@code JOB/TRAINING/POLICY/SERVICE/AGE_CARE/INDUSTRY}；</li>
 *   <li>{@code title} / {@code summary}：标题与摘要（模板常量文案，见交付的 DEVIATION）；</li>
 *   <li>{@code publishedAt}：发布时间。本期为 {@code null}——模板没有真实发布时刻，<b>不伪造时间戳</b>
 *       （契约中该字段可选）。</li>
 * </ul>
 *
 * <p>本视图不含账户标识，也不含由行为数据推断出的人格标签（spec「画像标签加密与不杀熟」）。</p>
 *
 * @param feedId      信息条目标识
 * @param type        信息类型（契约六枚举之一）
 * @param title       信息标题
 * @param summary     摘要（可空）
 * @param publishedAt 发布时间（本期恒 {@code null}：模板无真实发布时刻）
 */
public record FeedItemView(
        String feedId,
        String type,
        String title,
        String summary,
        String publishedAt) {
}