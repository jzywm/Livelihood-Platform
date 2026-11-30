package com.msz.trade.application.order;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;

/**
 * 订单号编解码（Ruling 1）：DB {@code order.order_id} 是 bigint 雪花，API 对外是
 * {@code "O-" + 十进制 order_id}；路径参数与响应都只走本类，禁止在业务代码里散落字符串拼接
 * （拼错前缀会让「订单不存在」与「参数格式错」两种 4xx 混在一起，排查成本最高）。
 *
 * <p><b>为什么不用 {@code O-YYYYMMDD-SEQ}</b>：er.md §5.4 明确 L2 号段兜底期间主键不含时间戳、
 * 分表路由只看 {@code created_at}；可读单号是「待评审」项，实现期不得先斩后奏。</p>
 *
 * <p><b>格式非法一律 3006（404）</b>：契约对四个写 operation 只声明 {@code 404 + 3006}（订单不存在），
 * 没有「订单号格式错」的独立码；把 {@code abc} 报成 400/500 会让前端把「订单不存在」误判为
 * 请求 bug（父验收 GAP6）。故解析失败与查无订单同码同状态，<b>不</b>泄漏「格式对但没这单」与
 * 「格式本身不对」的差异。</p>
 */
public final class OrderNumbers {

    /** API 订单号前缀（er.md §5.4 / openapi 示例 {@code O-20260901001}）。 */
    public static final String PREFIX = "O-";

    private OrderNumbers() {
    }

    /**
     * bigint 订单 ID → API 订单号。
     *
     * @param orderId 雪花订单 ID
     * @return {@code "O-<十进制>"}
     */
    public static String toApi(long orderId) {
        return PREFIX + orderId;
    }

    /**
     * API 订单号 → bigint 订单 ID（严格：必须 {@code O-} 前缀 + 纯十进制正整数）。
     *
     * @param apiOrderId 路径参数/调用方给的订单号
     * @return 雪花订单 ID
     * @throws TradeBusinessException 缺失/格式非法/超 bigint 一律 {@link ErrorCode#OBJECT_NOT_FOUND}
     *                                （3006 → 404，与「查无此单」同码，见类注释）
     */
    public static long parse(String apiOrderId) {
        String raw = apiOrderId == null ? "" : apiOrderId.trim();
        if (!raw.startsWith(PREFIX)) {
            throw notFound(raw);
        }
        String digits = raw.substring(PREFIX.length());
        if (digits.isEmpty() || !digits.chars().allMatch(Character::isDigit)) {
            throw notFound(raw);
        }
        try {
            return Long.parseLong(digits);
        } catch (NumberFormatException e) {
            throw notFound(raw);
        }
    }

    /** 订单号不存在/不可解析（统一 3006，不区分格式错与查无此单）。 */
    private static TradeBusinessException notFound(String raw) {
        return new TradeBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                "订单不存在（订单号非法或查无此单）：" + raw);
    }
}