/**
 * 信用分与红黑榜用例（CRED-12 / CRED-13 / CRED-14 + 每日榜单刷新）。
 *
 * <p>只做流程编排（读 DAO → 领域策略 → 组装 {@code pojo/bo}），不含 SQL、不含 Web 类型、
 * 不 import {@code controller} / {@code infrastructure}（G-05）。阈值与维度口径分别取
 * {@code domain/service/CreditScorePolicy} 与 {@code domain/service/ScoreDimPolicy}，
 * 本包不写死任何业务常量。</p>
 *
 * <p>Bean 装配在 {@code config/CredScheduleConfiguration}（应用层类为无注解纯对象，
 * 07 号 §2.5「端口由 config 注入」）。</p>
 */
package com.msz.cred.application.score;