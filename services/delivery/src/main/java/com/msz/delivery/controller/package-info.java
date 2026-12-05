/**
 * 接入层：{@code @RestController} / {@code @RestControllerAdvice}（07 号 §1.2、§5 第 3 条）。
 *
 * <p>本层只做「绑定校验入参 → 调用应用层 → 把结果装进 {@code Envelope<*View>} 或
 * {@code PageResult<*View>}」（G-14），不 import {@code repository} / {@code infrastructure}
 * （G-04）。视图转换与 traceId 读取等接入层工具放 {@code controller/support}。</p>
 */
package com.msz.delivery.controller;