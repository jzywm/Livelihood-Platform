package com.msz.prod.pojo.entity;

import java.time.Instant;

/**
 * {@code favorite_YYYYMM} 行载体（er.md §6.2 数据字典 / §7.2 表设计说明书，按月分表）。
 *
 * <p>物理表名按 {@code created_at} 的 UTC 月份路由（{@code favorite_YYYYMM}，只含月份、无 account 段）；
 * {@code accountId} + {@code createdAt} 是分表键，跨月无全局唯一约束，故 {@code favoriteId} 取全局号源
 * 拼 {@code fav_} 前缀（er.md §5.4）。{@code targetType} 两值 {@code ITEM}/{@code SUPPLIER} 以字符串承载。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class FavoriteEntity {

    /** 收藏号（业务号 {@code fav_} 前缀）。 */
    private String favoriteId;

    /** 收藏采购方（ACC 账户号），分表键之一。 */
    private long accountId;

    /** 收藏对象类型：ITEM / SUPPLIER。 */
    private String targetType;

    /** 收藏对象编号（item_id / supplier_id）。 */
    private String targetId;

    /** 对象名称快照（脱敏展示；权威在 item / CRED）。 */
    private String name;

    /** 收藏时间（UTC 归月依据），分表键之一。 */
    private Instant createdAt;

    public String getFavoriteId() {
        return favoriteId;
    }

    public void setFavoriteId(String favoriteId) {
        this.favoriteId = favoriteId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getTargetType() {
        return targetType;
    }

    public void setTargetType(String targetType) {
        this.targetType = targetType;
    }

    public String getTargetId() {
        return targetId;
    }

    public void setTargetId(String targetId) {
        this.targetId = targetId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}