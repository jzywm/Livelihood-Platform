/**
 * 「我的」页的经营端证照入口(P-08,可选页;tasks 4.5)。
 *
 * 与 `pages/home/quick-entries.ts` 同一做法:入口是**纯导航**,落点只取 `src/router` 的已注册路径,
 * URL 由 `buildPageUrl` 生成,页面不手拼串、不猜路径。
 *
 * 为什么单独成文件:入口的「去哪」与页面的「取数」无关——角色判据在 `use-mine.ts`
 * (经营侧角色才渲染入口),这里只回答落点。P-08 是可选页,非经营角色不可见(MUST NOT 看到后点击报错)。
 */

import { PAGE_PATHS, buildPageUrl } from '../../router'

/**
 * P-08 的落点:已注册路由 `/pages/merchant/ocr/index`(口径 `docs/01` 页面清单 P-08)。
 * 直接引用 `PAGE_PATHS.merchantOcr` 而非字面量,路由改名时只有注册表一处要改。
 */
export const MERCHANT_OCR_ENTRY_PATH = PAGE_PATHS.merchantOcr

/** 构造 P-08 的跳转 URL;该路由不登记任何 query 参数,故不带查询串 */
export const buildMerchantOcrUrl = (): string => buildPageUrl(MERCHANT_OCR_ENTRY_PATH)