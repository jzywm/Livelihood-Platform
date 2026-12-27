/**
 * 找好店列表 → P-04 一店一档的纯导航(任务 4.1;design D5:入口挂在数据载体上,跳转统一走 router)。
 *
 * 三条约束:
 * 1. 落点只用 `src/router` 的已注册路径,URL 由 `buildPageUrl` 生成,页面不手拼查询串
 *    (`merchantId` 含空格 / 斜杠时也由同一实现编码);
 * 2. P-04 是页面栈页,只用 `uni.navigateTo`——`switchTab` 打不开非 tab 页(微信平台约束);
 * 3. 读不到小程序运行时(单测 / jsdom)时静默不跳,不抛错、不改页面状态。
 */

import { PAGE_PATHS, buildPageUrl, isRegisteredRoute } from '../../router'
import { tryRuntime } from '../../runtime/uni'

/** 导航只取用得到的这一个 API,便于单测替换 */
interface MiniProgramNavigationRuntime {
  readonly navigateTo?: (options: { url: string }) => unknown
}

/** 读小程序运行时的导航能力;读不到时返回 null(调用方静默跳过) */
const readNavigationRuntime = (): MiniProgramNavigationRuntime | null =>
  tryRuntime<MiniProgramNavigationRuntime>('pages/shops/detail-nav')

/** P-04 的一店一档 URL:参数名与契约一致(`merchantId`),编码交给 `buildPageUrl` */
export const merchantDetailUrl = (merchantId: string): string =>
  buildPageUrl(PAGE_PATHS.shopDetail, { merchantId })

/** 打开某商户的一店一档;未注册路径不跳(不猜路径),运行时缺失不报错 */
export const openMerchantDetail = (merchantId: string): void => {
  const runtime = readNavigationRuntime()
  if (runtime === null) return
  const url = merchantDetailUrl(merchantId)
  if (!isRegisteredRoute(url)) return
  runtime.navigateTo?.({ url })
}
