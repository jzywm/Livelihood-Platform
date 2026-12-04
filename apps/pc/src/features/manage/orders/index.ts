/**
 * 经营端订单处理(M-25)特征模块统一出口(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2 / 5.2)。
 *
 * 页面从本文件取数据注入层、状态文案、动作可用性与详情/时间轴展示口径;行内动作组件、
 * 列工厂与详情抽屉由页面按路径直接引用(与 S-01 / 秒杀页的取用方式一致),
 * 避免出口文件成为第二个装配点。
 *
 * complete-trade-service 任务 8.1 / 8.2 新增 `detailDisplay`(视角判定、托管 / 应分金额 /
 * 时间轴文案)并随本文件导出;抽屉组件 `OrderDetailDrawer` 与列工厂一样按路径引用。
 */
export * from './data'
export * from './display'
export * from './actions'
export * from './detailDisplay'
export { default } from './data'