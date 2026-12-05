package com.msz.delivery.domain.model;

/**
 * 3007「状态不允许该操作」的 {@code data.reason} 枚举（契约
 * {@code services/delivery/docs/openapi.yaml} 的 {@code DeliveryErrorDetail.reason}，五个取值
 * 一个都不能增删，前端据此选择分支）。
 *
 * <p>本期交付面实际只会用到 {@link #STATUS_NOT_ALLOWED}（心跳 / 取货送达的状态闸门）、
 * {@link #GEOFENCE_FAILED}（围栏外）与 {@link #LOCATION_NOT_VISIBLE}（送达/取消后位置不可见）；
 * 其余两个是契约既有取值，保留以免后续组自造字符串。</p>
 */
public enum DeliveryErrorReason {

    /** 当前状态不允许该操作（如订单非 {@code DELIVERING} 时上报心跳）。 */
    STATUS_NOT_ALLOWED,

    /** 车型或载重不匹配（契约既有取值，本期交付面不触发）。 */
    VEHICLE_MISMATCH,

    /** 位置围栏校验失败（取货/送达时距目标点超出 {@code delivery.geofence-radius-m}）。 */
    GEOFENCE_FAILED,

    /** 派单/接单并发冲突（契约既有取值，本期交付面不触发）。 */
    DISPATCH_CONFLICT,

    /** 实时位置不可见（订单已离开 {@code DELIVERING}）。 */
    LOCATION_NOT_VISIBLE
}