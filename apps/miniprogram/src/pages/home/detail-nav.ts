/**
 * 首页红黑榜摘要卡 → P-04 一店一档的纯导航(任务 4.1;design D5)。
 *
 * 首页摘要卡的查询固定 `type=MERCHANT`,条目一定是商户;仍按主体类型判定一次,
 * 非商户主体没有一店一档页,置为不可点(spec「不可进入的入口不可点」),不猜落点。
 *
 * 落点只用已注册路由,URL 由 `buildPageUrl` 生成;P-04 是页面栈页,只走 `uni.navigateTo`。
 */

import { PAGE_PATHS, buildPageUrl, isRegisteredRoute } from '../../router'
import { tryRuntime } from '../../runtime/uni'

/** 导航只取用得到的这一个 API,便于单测替换 */
interface MiniProgramNavigationRuntime {
  readonly navigateTo?: (options: { url: string }) => unknown
}

/** 读小程序运行时的导航能力;读不到时返回 null(调用方静默跳过) */
const readNavigationRuntime = (): MiniProgramNavigationRuntime | null =>
  tryRuntime<MiniProgramNavigationRuntime>('pages/home/detail-nav')

/** 摘要行里可作为一店一档 `merchantId` 的字段:非商户主体返回 null(不可点) */
export const merchantIdOf = (subject: {
  readonly subjectType: string
  readonly subjectId: string
}): string | null => (subject.subjectType === 'MERCHANT' ? subject.subjectId : null)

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
