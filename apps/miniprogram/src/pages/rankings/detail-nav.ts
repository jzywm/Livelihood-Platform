/**
 * 红黑榜条目 → P-04 一店一档的纯导航(任务 4.1;design D5)。
 *
 * 只有商户能进一店一档,映射口径:
 * - 契约 `RedBlackItem` 只有一个主体编号 `subjectId`;`MERCHANT` 类主体的 `subjectId` 就是
 *   `merchantId`(证据:`apps/pc/src/mocks/handlers/cred.ts` 的榜单条目由 `item.merchantId` 派生;
 *   `docs/frontend/联调切换清单.md` 记「`MerchantListItem` 自带 `merchantId` … 可直接充作
 *   `CRED-12` 的 `subjectId`」);
 * - `PERSON` / `SUPPLIER` 主体没有一店一档页,条目置为不可点(spec「不可进入的入口不可点」),
 *   点击不发起跳转、也不弹错。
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
  tryRuntime<MiniProgramNavigationRuntime>('pages/rankings/detail-nav')

/** 榜单条目里可作为一店一档 `merchantId` 的字段:非商户主体返回 null(不可点) */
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

/**
 * 打开一条榜单条目:商户 → P-04;其它主体没有对应页面,直接返回(spec「不可进入的入口不可点」)。
 */
export const openRankingItem = (item: {
  readonly subjectType: string
  readonly subjectId: string
}): void => {
  const merchantId = merchantIdOf(item)
  if (merchantId === null) return
  openMerchantDetail(merchantId)
}
