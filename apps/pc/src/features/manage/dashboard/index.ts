/**
 * 经营端工作台(M-01)特征模块统一出口(openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 4.1)。
 *
 * 页面从本文件或同目录模块取数据注入层与展示件;目录结构与 `features/shops/` 一致
 * (domain 目录 + 数据模块),后续组在此目录内加纯展示件与测试。
 */
export * from './data'
export * from './metricModel'
export * from './DashboardMetricCard'
export { default } from './data'
