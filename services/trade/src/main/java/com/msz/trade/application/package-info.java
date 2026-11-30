/**
 * 应用层：用例编排（Flow / Query）与端口契约（{@code application/port}），
 * 只依赖 {@code domain} 与 {@code application/port}，不直接接触 Servlet / JDBC / Redis。
 *
 * <p>本组（任务 1.2）只建包骨架与职责边界；下单、支付、取消、发货、验收、互评、时间轴等
 * 用例类由后续任务按 design D1 的「9 + 1」范围补齐。依赖方向：不得 import
 * {@code controller} / {@code infrastructure}（07 号 G-05）。</p>
 */
package com.msz.trade.application;