/**
 * 应用层端口：业务用例需要、但实现属于技术细节的契约（实时位置存储、轨迹仓储、订单读取等）。
 *
 * <p>任务 4~7 组在这里声明端口接口；实现类落 {@code infrastructure}（如
 * {@code infrastructure/redis}），由 {@code config} 装配。端口实现不得反向依赖
 * {@code application}（07 号 §4.3 依赖倒置）。</p>
 */
package com.msz.delivery.application.port;