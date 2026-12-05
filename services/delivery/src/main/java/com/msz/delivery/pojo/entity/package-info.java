/**
 * ORM 行载体：类名无后缀，且不得以 {@code View} / {@code Body} / {@code Result} /
 * {@code Summary} / {@code Outcome} / {@code Item} 结尾（G-11）。
 *
 * <p>四张表（{@code delivery_order} / {@code delivery_order_event} / {@code delivery_track} /
 * {@code delivery_track_anchor}）的实体由任务 3.2 落位。</p>
 */
package com.msz.delivery.pojo.entity;