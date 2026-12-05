package com.msz.delivery.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code delivery_track} 行载体（er.md v1.3 §6.3 数据字典 / §7.3 表设计说明书）。
 *
 * <p><b>表名</b>：本期<b>单表</b> {@code delivery_track}（表名不带 {@code _YYYYMM} 后缀）；
 * 设计目标形态为按月分表 {@code delivery_track_YYYYMM}（er.md §5.2），分片键
 * {@code order_id} + {@code orderCreatedAt}（取订单 {@code created_at}），本期不启用路由（design D5）。</p>
 *
 * <p><b>只增不改 + 哈希链</b>（P-02）：{@code hash = SHA-256(前链 hash + 行数据 + 时间戳)}，
 * 同一 {@code order_id} 串行写（{@code SELECT ... FOR UPDATE} 锁 {@code delivery_track_anchor}，
 * design D9），链尾写入锚点 {@code last_hash}。{@code createdAt} 是写入时间、<b>不是路由键</b>。</p>
 *
 * <p>本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("delivery_track")
public class DeliveryTrackEntity {

    /** 轨迹 ID（雪花 ID，infra-idgen）。 */
    private long trackId;

    /** 所属配送单号（逻辑关联 delivery_order 非外键）。 */
    private String orderId;

    /** 轨迹经度。 */
    private BigDecimal lng;

    /** 轨迹纬度。 */
    private BigDecimal lat;

    /** 定位时间戳（骑手端心跳上报的服务端受理时刻）。 */
    private LocalDateTime at;

    /** 存证哈希 SHA-256(前链 hash + 行数据 + 时间戳)。 */
    private String hash;

    /** 写入时间（非路由键；库默认 CURRENT_TIMESTAMP(3)）。 */
    private LocalDateTime createdAt;

    public long getTrackId() {
        return trackId;
    }

    public void setTrackId(long trackId) {
        this.trackId = trackId;
    }

    public String getOrderId() {
        return orderId;
    }

    public void setOrderId(String orderId) {
        this.orderId = orderId;
    }

    public BigDecimal getLng() {
        return lng;
    }

    public void setLng(BigDecimal lng) {
        this.lng = lng;
    }

    public BigDecimal getLat() {
        return lat;
    }

    public void setLat(BigDecimal lat) {
        this.lat = lat;
    }

    public LocalDateTime getAt() {
        return at;
    }

    public void setAt(LocalDateTime at) {
        this.at = at;
    }

    public String getHash() {
        return hash;
    }

    public void setHash(String hash) {
        this.hash = hash;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}