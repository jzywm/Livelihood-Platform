/**
 * 经营端商品上架管理(M-22)特征模块统一出口
 * (openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 5.1)。
 *
 * 页面从本文件取数据注入层与展示件:
 * - `data`:列表 / 详情 / 规格库存取数与下架写函数(键由意图层给出);
 * - `display`:状态词、筛选项、售罄标记与规格格式化;
 * - `columns`:列表列工厂(D1:页面不直接写列数组;列表不设库存列,避免逐行取 SKU);
 * - `ProductSpecDrawer`:按需读取规格与库存的详情抽屉。
 */
export * from './data'
export * from './display'
export * from './columns'
export * from './ProductSpecDrawer'
export { default } from './data'