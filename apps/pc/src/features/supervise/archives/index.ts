/**
 * 监管端「全量档案核验」(R-02)特征模块统一出口 —— openspec 变更 add-supervise-pages ·
 * 任务 1.1 / 1.2 / 1.3。
 *
 * 页面从本文件取:
 * - 数据层(`./data`):CRED-3 列表查询、CRED-4 档案查询、每页条数与筛选类型;
 * - 证照状态口径(`./certStatus`):契约枚举收窄 + 文案 / 档位映射;
 * - 展示件(`./CertStatusBadge` / `./AnomalyTags`)、列定义(`./columns`)
 *   与抽屉内容(`./AuditArchiveDrawer`)。
 *
 * 路由注册与导航不在本模块(归 G6);受限表达由 G5 统一补齐,本模块只保证筛选 / 分页 /
 * 行抽屉在局部可降级(抽屉内四态不整页拦截)。
 */
export * from './data'
export * from './certStatus'
export * from './CertStatusBadge'
export * from './AnomalyTags'
export * from './columns'
export * from './AuditArchiveDrawer'