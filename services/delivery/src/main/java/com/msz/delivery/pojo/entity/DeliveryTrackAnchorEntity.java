package com.msz.delivery.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * {@code delivery_track_anchor} 行载体（er.md v1.3 §6.7 数据字典 / §7.8 表设计说明书，X-18）。
 *
 * <p><b>表名</b>：本期<b>单表</b> {@code delivery_track_anchor}（表名不带 {@code _YYYYMM} 后缀）；
 * 设计目标形态为随 {@code delivery_track} 同月分表（er.md §5.2），本期不启用路由（design D5）。</p>
 *
 * <p>每 {@code (orderId, month)} 一行，保存该订单该月最后一条轨迹的链 {@code hash}
 * （{@code lastHash}，即下一段哈希的输入）；<b>只更新 {@code lastHash}/{@code updatedAt}，不删除</b>，
 * 同一 {@code order_id} 的写入以本行 {@code SELECT ... FOR UPDATE} 串行化（design D9，不用 Redis 锁）。</p>
 *
 * <p>本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("delivery_track_anchor")
public class DeliveryTrackAnchorEntity {

    /** 所属配送单号（与 delivery_track.order_id 一致，同单同月）。 */
    private String orderId;

    /** 订单月 {@code YYYYMM}（按订单 created_at，作为 orderCreatedAt 的月份值）。 */
    private String month;

    /** 该订单该月最后一条轨迹的链 hash（下一段哈希的输入）。 */
    private String lastHash;

    /** 链尾最后追加时间（库默认 CURRENT_TIMESTAMP(3)）。 */
    private LocalDateTime updatedAt;

    public String getOrderId() {
        return orderId;
    }

    public void setOrderId(String orderId) {
        this.orderId = orderId;
    }

    public String getMonth() {
        return month;
    }

    public void setMonth(String month) {
        this.month = month;
    }

    public String getLastHash() {
        return lastHash;
    }

    public void setLastHash(String lastHash) {
        this.lastHash = lastHash;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}