package com.msz.trade.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code order_YYYYMM} 行载体（er.md §6.1 数据字典 / §7.1 表设计说明书，<b>按月分表</b>）。
 *
 * <p><b>表名</b>：裸表名 {@code order}（{@link TableName}）——物理表按 {@code created_at} 的
 * UTC 月份路由到 {@code order_YYYYMM}（{@code com.msz.common.sharding.MonthlyShardingInterceptor}，
 * 装配见 {@code config/TradeShardingConfiguration}）。{@code @TableName} 只声明「逻辑裸表名」，
 * SQL 一律手写在 {@code repository/OrderMapper}，<b>不</b>依赖 MyBatis-Plus 的 CRUD / 逻辑删除 /
 * 多租户 / 自动填充（父 agent Ruling 7）。</p>
 *
 * <p><b>时间类型</b>：一律 {@link LocalDateTime}，语义是 UTC 墙钟（数据源 {@code serverTimezone=UTC}，
 * er.md §6「UTC 存储」）；拦截器把 {@code LocalDateTime} 原样当 UTC 归月
 * （{@code ldt.toInstant(ZoneOffset.UTC)}），因此调用方必须传 UTC 墙钟值。</p>
 *
 * <p><b>金额类型</b>：{@code totalAmount} / {@code feeRate} 一律 {@link BigDecimal}，与库表
 * {@code decimal(18,2)} / {@code decimal(6,4)} 对齐，<b>禁止</b> {@code double}/{@code float} 中转
 * （design D13）。本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("order")
public class OrderEntity {

    /** 订单 ID（雪花）；API 输出 {@code O-} 前缀业务号字符串（er.md §5.4）。 */
    private long orderId;

    /** 买家账号，分片键之一。 */
    private long buyerId;

    /** 卖家账号（仅卖家本人可发货/审核）。 */
    private long sellerId;

    /** 商品编号（只读引用 PROD）。 */
    private String itemId;

    /** 商品名称快照（脱敏展示）。 */
    private String itemName;

    /** 数量（≥1）。 */
    private int qty;

    /** 订单总额（元，含服务费）：decimal(18,2) ↔ BigDecimal。 */
    private BigDecimal totalAmount;

    /** 服务费率（0.5%~1% 分品类公开，P-01）：decimal(6,4) ↔ BigDecimal。 */
    private BigDecimal feeRate;

    /** 备注（下单可选）。 */
    private String remark;

    /** 订单状态机 9 态（{@code PENDING_PAYMENT} 等），以字符串承载。 */
    private String status;

    /** 幂等键 Idempotency-Key；{@code uk_idem(buyer_id, idem_key)} NULL 豁免。 */
    private String idemKey;

    /** 买方名称（脱敏快照，权威实名在 ACC）。 */
    private String buyerName;

    /** 卖方名称（脱敏快照）。 */
    private String sellerName;

    /**
     * 收货人姓名（下单快照，design D3；V2 migration 新增列 {@code receiver_name varchar(64) NULL}）。
     *
     * <p>历史订单没有该快照，读回为 {@code null}——<b>不</b>用买家名称等字段回填（假地址比空值更糟）。
     * 仅买家本人可见（R-03）。</p>
     */
    private String receiverName;

    /** 收货人联系电话（下单快照，design D3；{@code receiver_phone varchar(32) NULL}；仅买家本人可见）。 */
    private String receiverPhone;

    /**
     * 收货地址（下单快照，design D3；{@code receiver_address varchar(255) NULL}）。
     *
     * <p>与提交值逐字一致往返（utf8mb4，中文按字符计长）；历史订单为 {@code null}。
     * 仅买家本人可见，输出按 R-03 脱敏（脱敏在接口层做，实体存原值）。</p>
     */
    private String receiverAddress;

    /** 下单时间（UTC 墙钟），分片键之一 + 分表路由依据。 */
    private LocalDateTime createdAt;

    /** 发货时间。 */
    private LocalDateTime shippedAt;

    /** 验收时间。 */
    private LocalDateTime acceptedAt;

    /**
     * 配送单号（design D4 / 口径 C-20；V5 migration 新增列 {@code delivery_order_id varchar(64) NULL}）。
     *
     * <p><b>只读</b>：由 DELIVERY 内部建单接口返回后写入，客户端不得提交，详情只回显。
     * <b>未建配送单时为 {@code null}</b>（历史订单 / 未带收货坐标 / 供应商未登记取货点 /
     * DELIVERY 不可用），<b>不</b>拿交易单号或空串兜底（{@code P-61} 的硬约束）。
     * 同一订单只写首个配送单号（写回语句带 {@code delivery_order_id IS NULL} 条件）。</p>
     */
    private String deliveryOrderId;

    public long getOrderId() {
        return orderId;
    }

    public void setOrderId(long orderId) {
        this.orderId = orderId;
    }

    public long getBuyerId() {
        return buyerId;
    }

    public void setBuyerId(long buyerId) {
        this.buyerId = buyerId;
    }

    public long getSellerId() {
        return sellerId;
    }

    public void setSellerId(long sellerId) {
        this.sellerId = sellerId;
    }

    public String getItemId() {
        return itemId;
    }

    public void setItemId(String itemId) {
        this.itemId = itemId;
    }

    public String getItemName() {
        return itemName;
    }

    public void setItemName(String itemName) {
        this.itemName = itemName;
    }

    public int getQty() {
        return qty;
    }

    public void setQty(int qty) {
        this.qty = qty;
    }

    public BigDecimal getTotalAmount() {
        return totalAmount;
    }

    public void setTotalAmount(BigDecimal totalAmount) {
        this.totalAmount = totalAmount;
    }

    public BigDecimal getFeeRate() {
        return feeRate;
    }

    public void setFeeRate(BigDecimal feeRate) {
        this.feeRate = feeRate;
    }

    public String getRemark() {
        return remark;
    }

    public void setRemark(String remark) {
        this.remark = remark;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getIdemKey() {
        return idemKey;
    }

    public void setIdemKey(String idemKey) {
        this.idemKey = idemKey;
    }

    public String getBuyerName() {
        return buyerName;
    }

    public void setBuyerName(String buyerName) {
        this.buyerName = buyerName;
    }

    public String getSellerName() {
        return sellerName;
    }

    public void setSellerName(String sellerName) {
        this.sellerName = sellerName;
    }

    public String getReceiverName() {
        return receiverName;
    }

    public void setReceiverName(String receiverName) {
        this.receiverName = receiverName;
    }

    public String getReceiverPhone() {
        return receiverPhone;
    }

    public void setReceiverPhone(String receiverPhone) {
        this.receiverPhone = receiverPhone;
    }

    public String getReceiverAddress() {
        return receiverAddress;
    }

    public void setReceiverAddress(String receiverAddress) {
        this.receiverAddress = receiverAddress;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getShippedAt() {
        return shippedAt;
    }

    public void setShippedAt(LocalDateTime shippedAt) {
        this.shippedAt = shippedAt;
    }

    public LocalDateTime getAcceptedAt() {
        return acceptedAt;
    }

    public void setAcceptedAt(LocalDateTime acceptedAt) {
        this.acceptedAt = acceptedAt;
    }

    public String getDeliveryOrderId() {
        return deliveryOrderId;
    }

    public void setDeliveryOrderId(String deliveryOrderId) {
        this.deliveryOrderId = deliveryOrderId;
    }
}