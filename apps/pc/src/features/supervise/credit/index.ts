/**
 * 监管端信用总览(R-04 · `/supervise/credit`)特征模块统一出口
 * (openspec 变更 add-supervise-pages · 任务 3.1 / 3.2)。
 *
 * 目录分工:
 * - `aggregate.ts`:按页并发聚合 CRED-12(限并发 6)+ 单条失败降级,纯函数、可单测;
 * - `data.ts`:两段取数(CRED-02 主体清单 / CRED-12 分数)与查询键,页面唯一的取数入口;
 * - `CreditOverview.tsx` / `CreditScoresTable.tsx`:列表区域与行级呈现(分档与语义色走
 *   `@minsheng/ui` 的 CreditScore,本目录不持阈值);
 * - 页面本体在 `apps/pc/src/pages/SuperviseCreditPage.tsx`,路由登记由接线组统一完成。
 */
export * from './aggregate'
export * from './data'
export * from './CreditOverview'
export * from './CreditScoresTable'
export { default } from './CreditOverview'