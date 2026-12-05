/**
 * 应用层私有工具：只被 {@code application} 使用、且不属于附件或技术实现的辅助逻辑
 * （时间口径、游标编解码、请求上下文读取等）。
 *
 * <p>本包不得被 {@code domain} 引用（07 号 G-06 的反向约束），也不得被 {@code controller}
 * 直接拿来做视图转换（视图转换落 {@code controller/support}）。</p>
 */
package com.msz.delivery.application.support;