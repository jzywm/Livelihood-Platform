package com.msz.prod.pojo.entity;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * {@code sku} 行载体（er.md §6.8 数据字典 / §7.8 表设计说明书，不分片）。
 *
 * <p>商品规格 + <b>普通库存账本</b>（D22 两套账）：{@code stock} 是本表可售库存，
 * 与秒杀活动库存 {@code seckill_sku.stock} 互不占用、互不回补；{@code version} 为
 * 乐观锁版本号（{@code stock} 增减据此 CAS）。唯一键 {@code uk_item_spec(item_id, spec)}
 * 保证「一商品一规格一行」，无规格取空串。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class SkuEntity {

    /** 雪花 ID（API 输出 {@code sku_} 前缀字符串）。 */
    private long skuId;

    /** 所属商品（逻辑关联 item，非 FK）。 */
    private long itemId;

    /** 规格名（无规格取空串，非 NULL）。 */
    private String spec;

    /** 该规格成交价（元，API 输出 string 小数）。 */
    private BigDecimal price;

    /** 可售库存（普通库存账本）。 */
    private int stock;

    /** 乐观锁版本号。 */
    private int version;

    /** 创建时间。 */
    private Instant createdAt;

    /** 最近更新时间。 */
    private Instant updatedAt;

    public long getSkuId() {
        return skuId;
    }

    public void setSkuId(long skuId) {
        this.skuId = skuId;
    }

    public long getItemId() {
        return itemId;
    }

    public void setItemId(long itemId) {
        this.itemId = itemId;
    }

    public String getSpec() {
        return spec;
    }

    public void setSpec(String spec) {
        this.spec = spec;
    }

    public BigDecimal getPrice() {
        return price;
    }

    public void setPrice(BigDecimal price) {
        this.price = price;
    }

    public int getStock() {
        return stock;
    }

    public void setStock(int stock) {
        this.stock = stock;
    }

    public int getVersion() {
        return version;
    }

    public void setVersion(int version) {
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