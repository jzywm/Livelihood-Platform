package com.msz.delivery.application.order;

/**
 * 配送单号口径（{@code er.md} §6.1 {@code order_id varchar(32)}：{@code D-} 前缀 + 号段/雪花数字，
 * 连续可读，如 {@code D-2026090801}）。
 *
 * <p>雪花 ID 十进制最多 19 位，加 {@code D-} 共 21 字符，落在 {@code varchar(32)} 内；不用 UUID
 * （不可读、不可按时间排序，且与 er.md 的「号段 id_allocator」口径不符）。</p>
 */
public final class DeliveryOrderNumbers {

    /** 配送单号前缀（{@code er.md} §6.1 / 契约 {@code InternalOrderCreateResult.orderId} 示例）。 */
    public static final String PREFIX = "D-";

    private DeliveryOrderNumbers() {
    }

    /**
     * 内部 bigint 号 → 对外配送单号。
     *
     * @param orderId {@code IdGenerator} 生成的唯一 ID
     * @return {@code "D-<十进制>"}
     */
    public static String toApi(long orderId) {
        return PREFIX + orderId;
    }
}