package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 收藏受理结果（用例输出，契约 {@code FavoriteResult} 的字段来源）。
 *
 * <p>契约只要求 {@code favoriteId}；{@code targetType}/{@code targetId}/{@code name}/
 * {@code createdAt} 供用例测试断言「按 UTC 月份写入、名称快照」用，控制器不外泄为响应字段。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record FavoriteCreated(
        String favoriteId,
        String targetType,
        String targetId,
        String name,
        Instant createdAt) {
}