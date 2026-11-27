/**
 * 应用层：用例编排（Flow / Query），只调用 {@code domain} 与 {@code application/port}，
 * 不直接接触 Servlet / JDBC / Redis。
 *
 * <p>本变更 16 个 operation 按用例切成上架、检索、详情、下架、审核、收藏、询价、秒杀等编排类
 * （design D2）；本组（任务 1.4）只建包骨架与职责边界，业务类由后续任务补齐。</p>
 *
 * <p>依赖方向：不得 import {@code controller} / {@code infrastructure}（07 号 G-05）。</p>
 */
package com.msz.prod.application;