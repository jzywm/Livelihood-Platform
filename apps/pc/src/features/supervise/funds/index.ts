/**
 * 监管端「资金流水审计与对账」(R-11)特征模块统一出口(openspec 变更 add-supervise-pages ·
 * 任务 2.1 / 2.2)。
 *
 * 页面从本文件取数据注入层、列定义、筛选值模型与导出逻辑;路由登记 / 导航接线不在这里
 * (属 G6 的写域),越权与受限表达由 G5 统一补齐。
 */
export * from './data'
export * from './display'
export * from './columns'
export * from './filters'
export * from './export'
export { default } from './data'