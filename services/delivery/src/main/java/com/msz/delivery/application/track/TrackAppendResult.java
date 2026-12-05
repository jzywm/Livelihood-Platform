package com.msz.delivery.application.track;

import java.time.LocalDateTime;

/**
 * 轨迹追加结果（{@code TrackChainWriter#append} 的返回）。
 *
 * <p>{@code appended=false} 表示「相邻重复点不重复入链」（同经纬度且紧邻）：此时未 INSERT、
 * 未更新链尾，{@code hash}/{@code occurredAt} 取既有最后一点，调用方据此仍可返回 200 受理。</p>
 *
 * @param appended   是否新增了轨迹点
 * @param hash       本次（或既有最后一点）的链哈希
 * @param occurredAt 本次（或既有最后一点）的服务端时间
 */
public record TrackAppendResult(boolean appended, String hash, LocalDateTime occurredAt) {
}