/**
 * 接入层私有工具：traceId 读取、{@code *View} 组装、请求头常量等。
 *
 * <p>本包不放 {@code @RestController}（G-03 只约束 {@code controller/} 直属类），也不做业务
 * 判断；纯转换逻辑只在这里（07 号 §2.4）。</p>
 */
package com.msz.delivery.controller.support;