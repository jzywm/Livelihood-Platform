package com.msz.delivery.pojo.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code delivery_order} 行载体（er.md v1.3 §6.1 数据字典 / §7.1 表设计说明书）。
 *
 * <p><b>表名</b>：本期<b>单表</b> {@code delivery_order}（{@link TableName}），表名不带
 * {@code _YYYYMM} 后缀；Mapper 保留 {@code @ShardingKey} 声明但<b>不启用</b>按月路由（design D5）。
 * 启用分表时的目标形态是 {@code delivery_order_YYYYMM}（er.md §5.2），届时只改路由开关、不改本类字段。</p>
 *
 * <p><b>时间类型</b>：一律 {@link LocalDateTime}，语义是 UTC 墙钟（数据源 {@code serverTimezone=UTC}，
 * er.md §6「UTC 存储」）；{@code createdAt} 是订单月路由键（event / track / anchor 以它作为
 * {@code orderCreatedAt} 路由参数），本期不参与路由计算。</p>
 *
 * <p><b>金额类型</b>：{@code totalAmount} / {@code deliveryFee} 一律 {@link BigDecimal}（decimal(18,2)），
 * 禁 {@code double}/{@code float} 中转；<b>本期两列只读占位 0.00</b>——内部建单契约不含金额字段，
 * DELIVERY 不计算、不结算（父 agent 裁决 R4 / 红线 R-01 / er.md §6.1），因此 Mapper 的 INSERT
 * <b>不写</b>这两列，由库默认值 {@code 0.00} 落位。</p>
 *
 * <p><b>本期新增两列</b>（er.md v1.3）：{@code tradeOrderId}（交易单号，{@code uk_trade_order} 唯一索引
 * = 建单幂等锚点，NULL 豁免；内部建单必传，R8）与 {@code riderAccountId}（骑手 ACC 账号 ID，
 * 空 = 待分配；替代本期不建的 {@code rider_profile}，design D3）。</p>
 *
 * <p>本类只有属性访问器、无业务方法（07 号 G-08 / C-1）。</p>
 */
@TableName("delivery_order")
public class DeliveryOrderEntity {

    /** 配送单号：{@code D-} 前缀业务号（号段 id_allocator，连续可读，如 D-2026090801）。 */
    private String orderId;

    /** 交易单号（TRADE 订单业务号，逻辑关联 TRADE.order 非外键）；{@code uk_trade_order} NULL 豁免。 */
    private String tradeOrderId;

    /** 下单消费者账号（ACC bigint 内部账号 ID，只读引用）；本人可见 + 越权 2002。 */
    private long consumerId;

    /** 商户编号（{@code m_} 前缀，只读引用）；本商户可见 + 越权 2002。 */
    private String merchantId;

    /** 商家名称快照（脱敏展示）。 */
    private String merchantName;

    /** 商铺取货点经度（下单快照，L-08 导航到商铺）。 */
    private BigDecimal merchantPickupLng;

    /** 商铺取货点纬度（下单快照）。 */
    private BigDecimal merchantPickupLat;

    /** 商铺取货地址详情（脱敏存储 R-07）。 */
    private String merchantPickupDetail;

    /** 收货经度（R-03 位置最小化/分级授权）。 */
    private BigDecimal addressLng;

    /** 收货纬度（R-03 位置最小化/分级授权）。 */
    private BigDecimal addressLat;

    /** 收货地址详情（脱敏存储 R-07）。 */
    private String addressDetail;

    /** 收货人姓名（脱敏存储）。 */
    private String receiverName;

    /** 收货人电话密文（{@code IV+Tag+Base64}，列长 varchar(255)；输出脱敏 138****5678）。 */
    private String receiverPhone;

    /** 商品清单 JSON 文本 {@code [{itemId, qty}]}（内部建单必填来源；MySQL JSON 列原样存取）。 */
    private String items;

    /** 订单总额（含配送费）：decimal(18,2) ↔ BigDecimal；<b>本期占位 0.00，不计算、不结算</b>（R4）。 */
    private BigDecimal totalAmount;

    /** 配送费快照：decimal(18,2) ↔ BigDecimal；<b>本期占位 0.00，不计算、不结算</b>（R4）。 */
    private BigDecimal deliveryFee;

    /** 货件类型 {@code NORMAL}/{@code OVERSIZED}（L-07）；库默认 NORMAL。 */
    private String cargoType = "NORMAL";

    /** 货件重量 kg（大件必填）。 */
    private BigDecimal cargoWeightKg;

    /** 货件体积 m3（大件必填）。 */
    private BigDecimal cargoVolumeM3;

    /** 车型要求 {@code E_BIKE}/{@code CAR}（L-07）；库默认 E_BIKE。 */
    private String vehicleRequired = "E_BIKE";

    /** 消费者备注。 */
    private String remark;

    /** 配送订单状态机当前态（9 态，同 openapi {@code DeliveryOrderStatus}）；库默认 PENDING_PAYMENT。 */
    private String status = "PENDING_PAYMENT";

    /** 骑手编号 {@code r_} 前缀（派单后回填；空 = 待派单）。 */
    private String riderId;

    /** 骑手 ACC 账号 ID；空 = 待分配（内部建单必传，D3）。 */
    private Long riderAccountId;

    /** 预计送达时间。 */
    private LocalDateTime estimatedAt;

    /** 下单时间；<b>订单月路由键</b>（event/track/anchor 的 orderCreatedAt 来源）。 */
    private LocalDateTime createdAt;

    public String getOrderId() {
        return orderId;
    }

    public void setOrderId(String orderId) {
        this.orderId = orderId;
    }

    public String getTradeOrderId() {
        return tradeOrderId;
    }

    public void setTradeOrderId(String tradeOrderId) {
        this.tradeOrderId = tradeOrderId;
    }

    public long getConsumerId() {
        return consumerId;
    }

    public void setConsumerId(long consumerId) {
        this.consumerId = consumerId;
    }

    public String getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(String merchantId) {
        this.merchantId = merchantId;
    }

    public String getMerchantName() {
        return merchantName;
    }

    public void setMerchantName(String merchantName) {
        this.merchantName = merchantName;
    }

    public BigDecimal getMerchantPickupLng() {
        return merchantPickupLng;
    }

    public void setMerchantPickupLng(BigDecimal merchantPickupLng) {
        this.merchantPickupLng = merchantPickupLng;
    }

    public BigDecimal getMerchantPickupLat() {
        return merchantPickupLat;
    }

    public void setMerchantPickupLat(BigDecimal merchantPickupLat) {
        this.merchantPickupLat = merchantPickupLat;
    }

    public String getMerchantPickupDetail() {
        return merchantPickupDetail;
    }

    public void setMerchantPickupDetail(String merchantPickupDetail) {
        this.merchantPickupDetail = merchantPickupDetail;
    }

    public BigDecimal getAddressLng() {
        return addressLng;
    }

    public void setAddressLng(BigDecimal addressLng) {
        this.addressLng = addressLng;
    }

    public BigDecimal getAddressLat() {
        return addressLat;
    }

    public void setAddressLat(BigDecimal addressLat) {
        this.addressLat = addressLat;
    }

    public String getAddressDetail() {
        return addressDetail;
    }

    public void setAddressDetail(String addressDetail) {
        this.addressDetail = addressDetail;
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

    public String getItems() {
        return items;
    }

    public void setItems(String items) {
        this.items = items;
    }

    public BigDecimal getTotalAmount() {
        return totalAmount;
    }

    public void setTotalAmount(BigDecimal totalAmount) {
        this.totalAmount = totalAmount;
    }

    public BigDecimal getDeliveryFee() {
        return deliveryFee;
    }

    public void setDeliveryFee(BigDecimal deliveryFee) {
        this.deliveryFee = deliveryFee;
    }

    public String getCargoType() {
        return cargoType;
    }

    public void setCargoType(String cargoType) {
        this.cargoType = cargoType;
    }

    public BigDecimal getCargoWeightKg() {
        return cargoWeightKg;
    }

    public void setCargoWeightKg(BigDecimal cargoWeightKg) {
        this.cargoWeightKg = cargoWeightKg;
    }

    public BigDecimal getCargoVolumeM3() {
        return cargoVolumeM3;
    }

    public void setCargoVolumeM3(BigDecimal cargoVolumeM3) {
        this.cargoVolumeM3 = cargoVolumeM3;
    }

    public String getVehicleRequired() {
        return vehicleRequired;
    }

    public void setVehicleRequired(String vehicleRequired) {
        this.vehicleRequired = vehicleRequired;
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

    public String getRiderId() {
        return riderId;
    }

    public void setRiderId(String riderId) {
        this.riderId = riderId;
    }

    public Long getRiderAccountId() {
        return riderAccountId;
    }

    public void setRiderAccountId(Long riderAccountId) {
        this.riderAccountId = riderAccountId;
    }

    public LocalDateTime getEstimatedAt() {
        return estimatedAt;
    }

    public void setEstimatedAt(LocalDateTime estimatedAt) {
        this.estimatedAt = estimatedAt;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}