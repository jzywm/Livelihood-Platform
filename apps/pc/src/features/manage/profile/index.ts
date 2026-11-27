/**
 * 经营端档案与价目表维护(M-03)特征模块统一出口(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2)。
 *
 * 页面从本文件取数据注入层与维护表单件;页面本身只负责版式与四态装配。
 */
export * from './data'
export * from './model'
export { ArchiveForm } from './ArchiveForm'
export { PriceListEditor } from './PriceListEditor'
export { default } from './data'