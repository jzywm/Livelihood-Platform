package com.msz.prod.application.seckill;

import java.time.Instant;

/**
 * 秒杀活动状态派生与库存比例的<b>唯一</b>实现（{@code er.md} §6.5 / 任务 11.1）。
 *
 * <p><b>唯一口径</b>：{@code status} 三值与契约 {@code SeckillActivityStatus} 逐字一致，
 * 由 {@code now} 与 {@code start_at}/{@code end_at} 派生：</p>
 * <ul>
 *   <li>{@code now < start_at} → {@code UPCOMING}（预告，可查不可下单）</li>
 *   <li>{@code start_at ≤ now < end_at} → {@code ONGOING}（唯一可下单态）</li>
 *   <li>{@code now ≥ end_at} → {@code ENDED}（可查不可下单，openapi 明示）</li>
 * </ul>
 *
 * <p><b>60s 校准任务用同一函数</b>：{@link SeckillStatusCalibrationTask} 调用 {@link #derive} 得到目标
 * 状态，再用 {@code SeckillActivityMapper.updateStatus} 条件回写（{@code status = expected}），
 * 因此「业务判定」与「库内留痕」不会出现两套口径。本类不读库、不写库、不碰 Redis。</p>
 *
 * <p>库存派生（D22 两套账）同样在此收敛：{@code totalStock} / {@code remainingStock} 由调用方传入
 * {@code seckill_sku} 的求和值，本类只算比例——活动表<b>不存</b>库存列，不存在第二份口径。</p>
 */
public final class SeckillStatusDeriver {

    /** 活动状态：预告（契约 {@code UPCOMING}）。 */
    public static final String UPCOMING = "UPCOMING";

    /** 活动状态：进行中（契约 {@code ONGOING}，唯一可下单态）。 */
    public static final String ONGOING = "ONGOING";

    /** 活动状态：已结束（契约 {@code ENDED}，可查不可下单）。 */
    public static final String ENDED = "ENDED";

    private SeckillStatusDeriver() {
    }

    /**
     * 按时间派生活动状态（唯一实现）。
     *
     * @param startAt 开抢时间（{@code null} 视为尚未配置 → {@code UPCOMING}）
     * @param endAt   结束时间（{@code null} 视为无法下单 → {@code ENDED}）
     * @param now     当前时刻（{@code null} 视为参数错误）
     * @return {@code UPCOMING} / {@code ONGOING} / {@code ENDED}
     * @throws IllegalArgumentException {@code now} 为空
     */
    public static String derive(Instant startAt, Instant endAt, Instant now) {
        if (now == null) {
            throw new IllegalArgumentException("派生活动状态需要当前时刻 now");
        }
        if (startAt == null || now.isBefore(startAt)) {
            return UPCOMING;
        }
        if (endAt == null || !now.isBefore(endAt)) {
            return ENDED;
        }
        return ONGOING;
    }

    /** 是否可下单：只有派生状态为 {@code ONGOING}（{@code ENDED} 可查不可下单）。 */
    public static boolean orderable(String derivedStatus) {
        return ONGOING.equals(derivedStatus);
    }

    /**
     * 已抢比例 = ({@code totalStock} - {@code remainingStock}) / {@code totalStock}。
     *
     * @param totalStock     活动分配量（Σ{@code seckill_sku.stock}，≥0）
     * @param remainingStock 剩余量（Σ({@code stock}-{@code sold})，≥0）
     * @return {@code [0,1]} 区间内的比例；{@code totalStock ≤ 0} 或余量越界时夹紧为 {@code 0}
     */
    public static double soldRatio(long totalStock, long remainingStock) {
        if (totalStock <= 0) {
            return 0D;
        }
        long sold = totalStock - Math.max(remainingStock, 0L);
        double ratio = (double) sold / (double) totalStock;
        if (ratio < 0D) {
            return 0D;
        }
        return Math.min(ratio, 1D);
    }

    /**
     * 凭证 TTL 用的「距结束剩余秒数」：{@code endAt - now}，向下取整、最小 {@code 1}。
     *
     * @param endAt 活动结束时间
     * @param now   当前时刻
     * @return 剩余秒数（≥1）
     */
    public static long secondsUntil(Instant endAt, Instant now) {
        if (endAt == null || now == null) {
            return 1L;
        }
        long seconds = endAt.getEpochSecond() - now.getEpochSecond();
        return Math.max(seconds, 1L);
    }
}