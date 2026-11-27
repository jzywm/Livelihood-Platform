/**
 * 经营端证照上传与 OCR(M-04)特征模块统一出口(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2 / 3.1 / 3.2)。
 *
 * 页面从本文件取:
 * - 数据注入层(`./data`):AI-1 / AI-3 端点函数与查询键;
 * - OCR 口径(`./ocr`):低置信阈值、轮询间隔与上限、低置信 / 需复核判定;
 * - 流程状态机(`./useOcrFlow`):创建任务 → 轮询 → 三态停止;
 * - 展示件(`./LicenseUploadForm` / `./OcrResultView`)与本地类型(`./types`)。
 *
 * 上传通道与低置信阈值的契约 / 口径缺口见 `data.ts` 文件头与交付 NEEDS。
 */
export * from './data'
export { default } from './data'
export * from './ocr'
export * from './types'
export * from './useOcrFlow'
export * from './LicenseUploadForm'
export * from './OcrResultView'
export * from './CertificateArchiveCard'