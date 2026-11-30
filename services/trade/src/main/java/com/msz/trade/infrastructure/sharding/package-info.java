/**
 * 月表目录（Ruling 2）：查 {@code information_schema.tables} 得到现有 {@code order_YYYYMM}，
 * 短缓存 30s；供 {@code application/order/OrderCommandService} 在只有 {@code order_id} 时
 * 逐月试查，禁止从雪花 ID 反推月份。
 */
package com.msz.trade.infrastructure.sharding;