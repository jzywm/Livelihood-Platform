/**
 * 履约时效自动流转的应用层（任务 5.1 ~ 5.4；spec「履约时效自动流转」/ design D4）。
 *
 * <p><b>本包内容</b>：{@link com.msz.trade.application.schedule.OrderAutoFlowService}（扫描过的订单并
 * 条件更新推进状态：{@code PENDING_PAYMENT → CLOSED}、{@code PENDING_ACCEPTANCE → COMPLETED}）、
 * {@link com.msz.trade.application.schedule.OrderAutoFlowPolicy}（两个时间阈值与单次扫描量，全部可配）、
 * {@link com.msz.trade.application.schedule.AutoFlowReport}（单轮扫描结果）与
 * {@link com.msz.trade.application.schedule.TaskLease}（多副本互斥用的租约抽象，实现落
 * {@code infrastructure/schedule/JdbcTaskLease}）。</p>
 *
 * <p><b>为什么租约抽到 application</b>：{@code application} 不得 import {@code infrastructure}
 * （07 号 G-05），而调度骨架（{@code @Scheduled} 的 Spring 装配）属于技术实现，必须落
 * {@code infrastructure/schedule}；两者之间只能靠本包的小接口对接。命名不以 {@code Port} 结尾，
 * 与 {@code application/order/OrderMonthLocator} 同口径（端口接口才进 {@code application/port}）。</p>
 *
 * <p><b>本包不做的事</b>：不装配 {@code @Scheduled}（在 {@code infrastructure/schedule}）、
 * 不直接读写 {@code scheduled_task_lease}（在 {@code repository}）、不新造状态/事件/角色词
 * （全部取 er.md 与 openapi.yaml 的既有值：系统动作用 {@code actorRole = OPERATOR}、
 * 事件类型沿用 {@code CANCELLED} / {@code ACCEPTED}，前端据此渲染「系统动作」徽标）。</p>
 */
package com.msz.trade.application.schedule;