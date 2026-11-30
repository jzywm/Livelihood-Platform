package com.msz.trade.repository;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import java.time.LocalDateTime;

/**
 * 按月分表路由的前置校验（父 agent Ruling 3 方案 a：<b>repository 边界校验后抛业务异常 1003</b>）。
 *
 * <p><b>为什么需要它</b>：{@code com.msz.common.sharding.MonthlyShardingInterceptor} 在
 * {@code createdAt} 缺失时抛 {@link IllegalStateException}。若让该异常直穿到 Web 层再全局映射，
 * 就把「任何 IllegalStateException → 1003」写成了规则 —— 那会把真正的程序缺陷也报成 400。
 * 本类改为<b>只在月表入口</b>显式校验：缺 {@code createdAt} → {@link TradeBusinessException}
 * （{@code ErrorCode.PARAM_RANGE} = 1003），由 {@code controller/GlobalExceptionHandler} 翻
 * {@code 400}；校验发生在 {@code openSession()} 之前，因此<b>不可能落库</b>。</p>
 *
 * <p><b>为什么不用全局 {@code IllegalStateException} 映射</b>：见 Ruling 3 原文「禁止把
 * {@code IllegalStateException} 全局无差别映射成 1003；也禁止把异常吞掉继续执行」。本类的异常
 * 是「显式、窄范围、带码」的，被处理器按码翻译，其它 {@code IllegalStateException} 仍按 500 兜底。</p>
 *
 * <p><b>为什么 {@code createdAt} 类型是 {@link LocalDateTime}</b>：拦截器只接受
 * {@code Instant} / {@code LocalDateTime}，而 {@code LocalDateTime} 会被原样当作 UTC 墙钟归月
 * （{@code ldt.toInstant(ZoneOffset.UTC)}）；数据源 {@code serverTimezone=UTC}，故列值与路由月份
 * 同一口径。传 {@code Instant} 则要求调用方处处换算，反而更容易错。</p>
 */
public final class ShardingKeySupport {

    /** 月表路由缺失 {@code created_at} 时的默认说明（日志/排查用，响应 message 取 ErrorCode 文案）。 */
    static final String MISSING_CREATED_AT = "按月分表缺少 created_at 参数，无法路由月表";

    private ShardingKeySupport() {
    }

    /**
     * 校验月表路由必需的时间参数；缺失即抛 1003。
     *
     * @param table     逻辑裸表名（{@code order} / {@code escrow}），只用于异常说明
     * @param createdAt 分的表路由依据（UTC 墙钟）
     * @return 原值（便于链式使用）
     * @throws TradeBusinessException 缺失时携带 {@link ErrorCode#PARAM_RANGE}（1003）
     */
    public static LocalDateTime requireCreatedAt(String table, LocalDateTime createdAt) {
        if (createdAt == null) {
            throw new TradeBusinessException(ErrorCode.PARAM_RANGE, MISSING_CREATED_AT + "，表=" + table);
        }
        return createdAt;
    }
}