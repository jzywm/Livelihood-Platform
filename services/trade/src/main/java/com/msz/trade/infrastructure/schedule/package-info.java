/**
 * 调度任务的技术实现层（任务 5.1 ~ 5.4；design D4）。
 *
 * <p><b>本包内容</b>：{@link com.msz.trade.infrastructure.schedule.OrderAutoFlowScheduler}
 * （{@code @Scheduled} 触发点 + 租约闸门：抢到才跑、跑完释放、异常不外泄）与
 * {@link com.msz.trade.infrastructure.schedule.JdbcTaskLease}（{@link com.msz.trade.application.schedule.TaskLease}
 * 的数据库实现：条件更新 + 必要插入 + 回读确认，父裁决 G5）。</p>
 *
 * <p><b>为什么 @Scheduled 落在这里</b>：{@code application} 不得 import 任何
 * {@code infrastructure}（07 号 G-05），而 {@code @Scheduled} / {@code TaskScheduler} 是 Spring 的
 * 技术细节；应用层只暴露「给定 now 推进哪些订单」的用例
 * （{@link com.msz.trade.application.schedule.OrderAutoFlowService}），由本包驱动。
 * 装配入口在 {@code config/TradeScheduleConfiguration}（{@code @EnableScheduling} 也只在那里开）。</p>
 *
 * <p><b>不依赖 Redis</b>：本机与 CI 都没有 Redis（6379 不通），租约走 MySQL 的
 * {@code scheduled_task_lease}（V2 已建表），与「条件更新推进状态」同源（design D4）。</p>
 */
package com.msz.trade.infrastructure.schedule;