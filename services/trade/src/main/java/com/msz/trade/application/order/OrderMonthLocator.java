package com.msz.trade.application.order;

import java.time.YearMonth;
import java.util.List;

/**
 * 月表目录（Ruling 2）：只回答「当前库里有哪几张 {@code order_YYYYMM} 月表」。
 *
 * <p><b>为什么需要它</b>：{@code pay}/{@code cancel}/{@code ship}/详情只拿到 {@code order_id}，
 * 而月表路由键是 {@code created_at}（分片键 {@code buyer_id} + {@code created_at}）。er.md §5.4
 * 明令 <b>L2 号段兜底期间不得依赖 ID 内嵌时间戳</b>做路由，所以只能「按现有月表逐月试查、
 * 命中后拿 {@code created_at} 再走后续」——本接口提供「现有月表」这一份清单。
 *
 * <p><b>为什么在 application 而不是 infrastructure</b>：application 不得 import
 * {@code infrastructure}（G-05），实现类 {@code infrastructure/sharding/OrderMonthCatalog} 反向依赖
 * 本接口；本组写域不含 {@code application/port/}，故接口落在 {@code application/order}。
 * 命名不以 {@code Port} 结尾，避免与 07 号 §2.5「端口接口只放 application/port」的口径冲突。</p>
 */
public interface OrderMonthLocator {

    /**
     * 当前库中已存在的订单月表月份（升序）。
     *
     * <p>无月表（如空库/迁移未跑）返回空列表，不返回 {@code null}；调用方据此按「订单不存在」处理。</p>
     *
     * @return 升序月份列表（不可变快照）
     */
    List<YearMonth> orderMonths();
}