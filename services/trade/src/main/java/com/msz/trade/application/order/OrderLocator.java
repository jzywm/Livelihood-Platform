package com.msz.trade.application.order;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.repository.OrderDao;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.List;
import java.util.Objects;

/**
 * 订单号 → 订单行 的月表定位（Ruling 2）：对 {@link OrderMonthLocator} 报出的现有月表逐月点查，
 * 命中即返回（含真实 {@code created_at}）；查无 → {@code 3006}。
 *
 * <p><b>为什么不从雪花 ID 反推月份</b>：er.md §5.4 明令 L2 号段兜底期间主键不含时间戳，
 * 且分表路由只看业务字段 {@code created_at}；拿 ID 前 41 位当时间的做法在回拨切号段后会把订单
 * 定位到错误的月表（或干脆查不到）。</p>
 *
 * <p><b>为什么抽成独立类</b>：写链路（{@link OrderCommandService}）与查询面
 * （{@code application/query/OrderQueryService}）都要按订单号定位，两处各写一遍会在
 * 「查无订单是 3006 还是 404」这类口径上分叉；收敛到本类后只有一份实现。</p>
 */
public final class OrderLocator {

    private OrderLocator() {
    }

    /**
     * 按订单号在现有月表中逐月点查。
     *
     * <p>每张月表一次点查，代价与月表数成正比（本期 ≤3）；传该月首日只为驱动月表改写，
     * 不进 WHERE（拦截器按 {@code createdAt} 的 UTC 月份路由）。</p>
     *
     * @param orderDao     订单 DAO（点查方法 {@code selectByOrderIdOnly}）
     * @param monthLocator 现有月表目录
     * @param orderId      雪花订单 ID
     * @return 订单行（非空）
     * @throws TradeBusinessException 查无此单（{@link ErrorCode#OBJECT_NOT_FOUND} → 404）
     */
    public static OrderEntity locate(OrderDao orderDao, OrderMonthLocator monthLocator, long orderId) {
        Objects.requireNonNull(orderDao, "orderDao");
        Objects.requireNonNull(monthLocator, "monthLocator");
        List<YearMonth> months = monthLocator.orderMonths();
        for (YearMonth month : months) {
            LocalDateTime firstDay = month.atDay(1).atStartOfDay();
            OrderEntity order = orderDao.selectByOrderIdOnly(orderId, firstDay);
            if (order != null) {
                return order;
            }
        }
        throw new TradeBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                "订单不存在：" + OrderNumbers.toApi(orderId) + "（已扫月表=" + months.size() + "）");
    }
}