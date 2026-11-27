/**
 * 经营端商品上架管理(M-22)特征模块统一出口
 * (openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 5.1)。
 *
 * 页面从本文件取数据注入层与展示件:
 * - `data`:列表 / 详情取数与下架写函数(键由意图层给出);
 * - `display`:状态词、筛选项、库存缺口标注与规格格式化;
 * - `columns`:列表列工厂(D1:页面不直接写列数组);
 * - `ProductSpecDrawer`:按需读取规格的详情抽屉。
 */
export * from './data'
export * from './display'
export * from './columns'
export * from './ProductSpecDrawer'
export { default } from './data'