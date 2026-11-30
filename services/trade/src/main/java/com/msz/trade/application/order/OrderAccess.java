package com.msz.trade.application.order;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.OrderEntity;

/**
 * 订单访问控制（spec「买卖双方权限边界」/ Ruling 4）：只回答「这个人能不能碰这张单」，不做业务判断。
 *
 * <p><b>判定口径</b>：</p>
 * <ul>
 *   <li>支付 / 取消 / 验收 / 详情：<b>仅买家本人</b>（{@link #requireBuyer}）；</li>
 *   <li>发货：仅卖家本人（{@link #requireSeller}）；</li>
 *   <li>时间轴：买家、卖家与 {@code REGULATOR}（{@link #requireTimelineVisible}）——
 *       监管只读，不进入任何写操作放行名单。</li>
 * </ul>
 *
 * <p><b>为什么越权检查必须在构造业务视图之前</b>：spec 要求 {@code 403 + 2002} 的响应体
 * 「不含商品名、金额等业务字段」。只要先抛异常、后组装视图，错误出口就只会输出统一错误信封
 * （{@code data=null}），不需要在响应侧再做脱敏。</p>
 *
 * <p><b>为什么与 {@link OrderActor} 分开</b>：身份是「谁在调用」，访问控制是「能碰哪张单」；
 * 前者由网关注入、与本服务无关，后者是本域的业务规则，集中在这里便于逐条对照 spec。</p>
 */
public final class OrderAccess {

    /** 六方角色中的监管方（只读；时间轴可见，写操作一律不放行）。 */
    public static final String ROLE_REGULATOR = "REGULATOR";

    private OrderAccess() {
    }

    /** 仅买家本人：支付 / 取消 / 验收 / 详情。非本人 → {@code 403 + 2002}。 */
    public static void requireBuyer(OrderEntity order, OrderActor actor) {
        if (actor == null || actor.userId() != order.getBuyerId()) {
            throw forbidden("仅买家本人可操作该订单：orderId=" + OrderNumbers.toApi(order.getOrderId()));
        }
    }

    /** 仅卖家本人：发货。非本人 → {@code 403 + 2002}（监管角色同样不在放行名单）。 */
    public static void requireSeller(OrderEntity order, OrderActor actor) {
        if (actor == null || actor.userId() != order.getSellerId()) {
            throw forbidden("仅卖家本人可发货：orderId=" + OrderNumbers.toApi(order.getOrderId()));
        }
    }

    /**
     * 时间轴可见性：买家、卖家与 {@code REGULATOR}；其他账户 → {@code 403 + 2002}。
     *
     * <p>{@code REGULATOR} 只读，不因角色放行任何写操作。</p>
     */
    public static void requireTimelineVisible(OrderEntity order, OrderActor actor) {
        boolean participant = actor != null
                && (actor.userId() == order.getBuyerId() || actor.userId() == order.getSellerId());
        boolean regulator = actor != null && ROLE_REGULATOR.equals(trim(actor.role()));
        if (!participant && !regulator) {
            throw forbidden("仅交易双方与监管可读该订单时间轴：orderId=" + OrderNumbers.toApi(order.getOrderId()));
        }
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private static TradeBusinessException forbidden(String message) {
        return new TradeBusinessException(ErrorCode.FORBIDDEN, message);
    }
}