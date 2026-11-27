/**
 * 经营端订单处理(M-25)特征模块统一出口(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2 / 5.2)。
 *
 * 页面从本文件取数据注入层、状态文案与动作可用性模型;行内动作组件与列工厂由页面按路径
 * 直接引用(与 S-01 / 秒杀页的取用方式一致),避免出口文件成为第二个装配点。
 */
export * from './data'
export * from './display'
export * from './actions'
export { default } from './data'