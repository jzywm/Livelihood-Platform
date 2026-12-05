/**
 * 应用层：用例流程编排（建单、心跳、轨迹查询、取货/送达上报的编排在此，业务实现归任务 4~7 组）。
 *
 * <p>本层只依赖 {@code domain} 与 {@code application/port} 的契约，不直接 import
 * {@code controller} / {@code infrastructure}（07 号 G-05）：需要外部能力时先在本层端口声明，
 * 实现落 {@code infrastructure}，由 {@code config} 装配。</p>
 */
package com.msz.delivery.application;