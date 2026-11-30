/**
 * 交易写用例的应用编排层（07 号 §2.5，本变更 G7 组落地）：下单 / 支付 / 取消 / 发货。
 *
 * <p><b>本包内容</b>：{@link com.msz.trade.application.order.OrderCommandService}（四条写用例，
 * 状态机 + 条件更新 + 双层幂等 + 越权 + 跨域出口）、{@link com.msz.trade.application.order.OrderNumbers}
 * （{@code O-} 前缀编解码，Ruling 1）、{@link com.msz.trade.application.order.OrderActor}
 * （网关注入的身份上下文）、{@link com.msz.trade.application.order.OrderMonthLocator}
 * （现有月表目录，Ruling 2）与 {@link com.msz.trade.application.order.OrderIdempotencyGuard}
 * （下单幂等第 1 层，Ruling 3）。</p>
 *
 * <p><b>依赖方向</b>：application 可以依赖 {@code repository} 的 DAO 与 {@code pojo}，但不得 import
 * {@code controller} / {@code infrastructure}（07 号 G-05）。本组写域不含 {@code application/port/}，
 * 故两个由 infrastructure 实现的小接口落在本包且不以 {@code Port} 结尾——避免与
 * 「端口接口只放 application/port」的口径冲突。</p>
 *
 * <p><b>知识</b>：状态枚举、托管状态、事件类型都只取 er.md 与 openapi.yaml 的既有值；
 * 不自造状态字符串，不新增列，不改契约。</p>
 */
package com.msz.trade.application.order;