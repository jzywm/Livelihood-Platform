package com.msz.trade.application.schedule;

/**
 * 单轮履约时效扫描的结果（任务 5.1 ~ 5.4）：只统计<b>真正推进成功</b>的行数。
 *
 * <p><b>两个数的含义</b>：{@code closed} = 本轮把 {@code PENDING_PAYMENT} 条件更新成 {@code CLOSED}
 * 的订单数；{@code confirmed} = 本轮把 {@code PENDING_ACCEPTANCE} 条件更新成 {@code COMPLETED}
 * （并放款）的订单数。</p>
 *
 * <p><b>为什么不是「扫到几行」</b>：条件更新影响 0 行（另一实例刚推进、状态已变）的订单不计入
 * ——判据只有「这次是不是我改的」，这样「多副本只执行一次」在上报口径上也是自证的：
 * 两轮扫描的 {@code closed} 之和恒等于被关掉的订单数，不会出现「两边都报 1、库里只有 1 条」。</p>
 *
 * @param closedCount    本轮成功关单的订单数
 * @param confirmedCount 本轮成功自动确认（放款）的订单数
 */
public record AutoFlowReport(int closedCount, int confirmedCount) {

    /** 本轮是否有任何订单被推进（日志与用例的快速判据）。 */
    public boolean changed() {
        return closedCount > 0 || confirmedCount > 0;
    }
}