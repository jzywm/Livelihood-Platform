package com.msz.prod.pojo.entity;

import java.time.Instant;

/**
 * {@code seckill_sku} 行载体（er.md §6.6 数据字典 / §7.6 表设计说明书，不分片）。
 *
 * <p>活动库存<b>独立账本</b>（D22 两套账）：{@code stock} 为活动分配量（初始化后不变）、
 * {@code sold} 为已售件数（含待支付）、{@code version} 为乐观锁版本号
 * （{@code UPDATE ... SET sold = sold ± ?, version = version + 1 WHERE version = ?}）；
 * 余量 = {@code stock - sold}，不占用商品库存 {@code sku.stock}。唯一键
 * {@code uk_activity_spec(activity_id, spec)} 保证「一活动一规格一行」，无规格取空串。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class SeckillSkuEntity {

    /** 雪花 ID（仅内部主键，API 不输出）。 */
    private long seckillSkuId;

    /** 所属活动（逻辑关联 seckill_activity，非 FK）。 */
    private String activityId;

    /** 规格（无规格取空串，非 NULL）。 */
    private String spec;

    /** 活动库存总量（D22 独立账本，初始化后不变）。 */
    private int stock;

    /** 已售件数（含待支付；回补时同额回退）。 */
    private int sold;

    /** 乐观锁版本号。 */
    private long version;

    /** 创建时间。 */
    private Instant createdAt;

    /** 最近更新时间。 */
    private Instant updatedAt;

    public long getSeckillSkuId() {
        return seckillSkuId;
    }

    public void setSeckillSkuId(long seckillSkuId) {
        this.seckillSkuId = seckillSkuId;
    }

    public String getActivityId() {
        return activityId;
    }

    public void setActivityId(String activityId) {
        this.activityId = activityId;
    }

    public String getSpec() {
        return spec;
    }

    public void setSpec(String spec) {
        this.spec = spec;
    }

    public int getStock() {
        return stock;
    }

    public void setStock(int stock) {
        this.stock = stock;
    }

    public int getSold() {
        return sold;
    }

    public void setSold(int sold) {
        this.sold = sold;
    }

    public long getVersion() {
        return version;
    }

    public void setVersion(long version) {
        this.version = version;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}