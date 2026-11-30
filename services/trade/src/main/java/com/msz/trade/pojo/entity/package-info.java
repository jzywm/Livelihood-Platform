/**
 * 持久化实体：与 {@code er.md} 的表一一对应（{@code order_YYYYMM} / {@code escrow_YYYYMM} /
 * {@code trade_review} / {@code order_event}），无业务方法；类名不得以
 * {@code View|Body|Result|Summary|Outcome|Item} 结尾（07 号 G-11）。
 *
 * <p>金额字段一律 {@code BigDecimal}，与库表 {@code decimal(18,2)} 对齐（design D13）。</p>
 */
package com.msz.trade.pojo.entity;