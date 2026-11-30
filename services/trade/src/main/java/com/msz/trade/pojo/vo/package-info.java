/**
 * 出参：{@code Envelope<T>} / {@code PageResult<T>} 的类型参数（{@code *View}），字段即响应结构。
 *
 * <p>不得引用 domain / entity 类型；控制器不得返回 domain / entity（design D14、07 号
 * G-09 / G-14）。本组只落 {@link com.msz.trade.pojo.vo.HealthView}。</p>
 */
package com.msz.trade.pojo.vo;