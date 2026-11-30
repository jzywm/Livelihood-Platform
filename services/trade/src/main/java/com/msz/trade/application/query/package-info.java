/**
 * 交易查询面用例（任务 6.1 ~ 6.3）：订单列表、订单详情聚合、订单时间轴。
 *
 * <p>只读、不改任何数据行；与写链路（{@code application/order}）共用 {@code OrderActor}（身份）、
 * {@code OrderLocator}（月表定位）、{@code OrderAccess}（越权判定）与 {@code OrderAmounts}
 * （分账金额口径），不再各写一套。</p>
 */
package com.msz.trade.application.query;