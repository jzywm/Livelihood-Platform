/**
 * 页面级登录守卫(任务 1.5)。
 *
 * 必须在页面的 onLoad 与 onShow 各调一次:
 * - onLoad 覆盖「直接打开该页 URL」与首次进入;
 * - onShow 覆盖「已加载过的页面再次被切回」(tab 切换不会重新 onLoad)。
 * 直接打开登录页时的 `redirect` 来路由守卫写入,本 composable 只转交目标,不拼接来路。
 */

import { onLoad, onShow } from '@dcloudio/uni-app'
import { guardCurrentRoute } from '../../router'
import type { QueryInput, RouteTarget } from '../../router'

/** 给一个受保护页面装上登录守卫 */
export const usePageGuard = (path: string): void => {
  let lastQuery: QueryInput = {}
  const check = (query?: QueryInput): void => {
    if (query !== undefined) lastQuery = query
    const target: RouteTarget = { path, query: lastQuery }
    guardCurrentRoute(target)
  }
  onLoad((query?: Record<string, unknown>) => check(query as QueryInput | undefined))
  onShow(() => check())
}
