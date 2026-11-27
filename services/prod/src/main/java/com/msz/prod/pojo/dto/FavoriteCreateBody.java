package com.msz.prod.pojo.dto;

/**
 * 收藏请求体（契约 {@code FavoriteRequest}；G-10 要求类型名以 {@code Body} 结尾）。
 *
 * <p><b>字段口径</b>：{@code targetType} 取契约枚举 {@code ITEM}/{@code SUPPLIER}；
 * {@code targetId} 是收藏对象编号（商品或供应商）。契约没有 {@code name} 字段——
 * 名称是<b>收藏时的服务端快照</b>：{@code ITEM} 取本地 {@code item.name}，
 * {@code SUPPLIER} 无名称权威源，快照取 {@code targetId}（design D6 第 7 条：不校验存在性）。
 * 枚举与长度校验在 {@code application/favorite/FavoriteRules}，本类只承载数据、
 * 不含业务方法（G-08）。</p>
 *
 * @param targetType 收藏对象类型（ITEM / SUPPLIER）
 * @param targetId   收藏对象编号
 */
public record FavoriteCreateBody(
        String targetType,
        String targetId) {
}