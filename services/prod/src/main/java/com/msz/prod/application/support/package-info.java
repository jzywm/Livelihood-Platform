/**
 * 应用层内部支撑：被多个用例复用的无状态解析 / 归一工具。
 *
 * <p>本变更的落点是供应商归属解析 {@code SupplierBindingResolver}（只吃 {@code accountId}、
 * 返回 {@code supplierId} 或「未绑定」，不读 HTTP 头），由后续任务补齐。</p>
 */
package com.msz.prod.application.support;