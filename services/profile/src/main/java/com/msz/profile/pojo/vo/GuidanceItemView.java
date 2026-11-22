package com.msz.profile.pojo.vo;

import java.util.List;

/**
 * 一条使用引导视图（{@code GuidanceResult.items[]}，契约 {@code openapi.yaml} 的
 * {@code GuidanceItem}：必填 {@code guidanceId} / {@code title} / {@code steps}）。
 *
 * <p>{@code targetRoute} 是可选的目标页面路由（契约示例 {@code /manage/shop}）；本视图不拼接
 * 域名或查询串，只给服务内的前端路由。</p>
 *
 * @param guidanceId  引导标识（代码内模板的稳定常量，design D6）
 * @param title       引导主题
 * @param steps       步骤引导（按顺序）
 * @param targetRoute 目标页面路由（可空）
 */
public record GuidanceItemView(
        String guidanceId,
        String title,
        List<String> steps,
        String targetRoute) {
}