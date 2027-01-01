/**
 * 路由注册表单测(任务 1.5;spec「tabBar 与路由约定」三条 Scenario)。
 *
 * 断言的是「注册表 ↔ pages.json ↔ 契约参数名」三者一致:
 * - 4 个常驻 tab + 10 条非 tab 路径齐全,与 `src/pages.json` 逐条对齐;
 * - 一页一路由:注册路径不带查询串、无重复、tab 与非 tab 不相交、无同页多模式;
 * - 参数名是契约名(红黑榜 `type` / `listType`,一店一档 `merchantId`)。
 */

import { describe, expect, it } from 'vitest'
import { LOGIN_ROUTE as SESSION_LOGIN_ROUTE } from '../session'
import pagesJson from '../pages.json'
import {
  HOME_ROUTE,
  LOGIN_ROUTE,
  NON_TAB_ROUTES,
  PAGE_PATHS,
  PAGE_ROUTES,
  TAB_ROUTES,
  buildPageUrl,
  findRoute,
  isRegisteredRoute,
  isTabRoute,
  normalizePath,
  requiresAuth,
} from './routes'

/** pages.json 里除注册表之外的工程页(1.4 组的数据区四态示例页,本组只保留不删) */
const ENGINEERING_PAGES = ['/pages/dev/states/index']

const jsonPagePaths = pagesJson.pages.map((page) => `/${page.path}`)
const registeredPagePaths = PAGE_ROUTES.map((route) => route.path)

describe('tabBar 与路由注册表', () => {
  it('注册 4 个常驻 tab:首页 / 找好店 / 红黑榜 / 我的', () => {
    expect(TAB_ROUTES).toHaveLength(4)
    expect(TAB_ROUTES.map((route) => route.title)).toEqual(['首页', '找好店', '红黑榜', '我的'])
    expect(TAB_ROUTES.map((route) => route.path)).toEqual([
      PAGE_PATHS.home,
      PAGE_PATHS.shops,
      PAGE_PATHS.rankings,
      PAGE_PATHS.mine,
    ])
    expect(TAB_ROUTES.every((route) => route.kind === 'tab')).toBe(true)
    expect(TAB_ROUTES.map((route) => route.id)).toEqual(['P-02', 'P-03', 'P-05', 'P-06'])
  })

  it('注册 11 条非 tab 页面路径,一页一路由(不出现同页多模式)', () => {
    expect(NON_TAB_ROUTES).toHaveLength(11)
    expect(NON_TAB_ROUTES.every((route) => route.kind === 'stack')).toBe(true)
    expect(NON_TAB_ROUTES.map((route) => route.id)).toEqual([
      'P-01',
      'P-04',
      'P-07',
      'P-08',
      'P-09',
      'P-10',
      'P-18',
      'P-11',
      'P-12',
      'P-13',
      'P-14',
    ])
    // 一页一路由:路径不带查询串、不含 `=`(参数一律走 query,不进路径)
    for (const route of NON_TAB_ROUTES) {
      expect(route.path.startsWith('/pages/')).toBe(true)
      expect(route.path).not.toContain('?')
      expect(route.path).not.toContain('=')
      expect(route.path).toBe(route.path.toLowerCase())
    }
    // 没有重复路径,tab 与非 tab 不相交
    expect(new Set(registeredPagePaths).size).toBe(PAGE_ROUTES.length)
    const tabPaths = new Set(TAB_ROUTES.map((route) => route.path))
    expect(NON_TAB_ROUTES.some((route) => tabPaths.has(route.path))).toBe(false)
  })

  it('15 条注册路由与 pages.json 逐条一致,登录页排在最前的非 tab 位置', () => {
    expect(PAGE_ROUTES).toHaveLength(15)
    expect(jsonPagePaths.filter((path) => !ENGINEERING_PAGES.includes(path))).toEqual(
      registeredPagePaths,
    )
    // 1.4 组的数据区四态示例页必须仍在 pages.json 里
    expect(jsonPagePaths).toContain(ENGINEERING_PAGES[0])
    expect(PAGE_ROUTES[0]?.path).toBe(HOME_ROUTE)
    expect(LOGIN_ROUTE).toBe(SESSION_LOGIN_ROUTE)
  })

  it('tabBar 的 4 项与注册表 tab 完全对应', () => {
    expect(pagesJson.tabBar.list.map((item) => `/${item.pagePath}`)).toEqual(
      TAB_ROUTES.map((route) => route.path),
    )
    expect(pagesJson.tabBar.list.map((item) => item.text)).toEqual(
      TAB_ROUTES.map((route) => route.title),
    )
  })

  it('除登录页外全部需要登录,未注册路径按受保护处理', () => {
    expect(requiresAuth(LOGIN_ROUTE)).toBe(false)
    expect(
      PAGE_ROUTES.filter((route) => route.path !== LOGIN_ROUTE).every((route) =>
        requiresAuth(route.path),
      ),
    ).toBe(true)
    expect(requiresAuth('/pages/not-registered/index')).toBe(true)
    expect(requiresAuth('/pages/mine/index?from=push')).toBe(true)
    expect(requiresAuth('/pages/login/index?redirect=%2Fpages%2Fmine%2Findex')).toBe(false)
  })

  it('参数名与契约一致:红黑榜 type/listType、一店一档 merchantId、物流 orderId', () => {
    expect(findRoute(PAGE_PATHS.rankings)?.queryParams).toEqual([
      'type',
      'listType',
      'page',
      'pageSize',
    ])
    expect(findRoute(PAGE_PATHS.shopDetail)?.queryParams).toEqual(['merchantId'])
    expect(findRoute(PAGE_PATHS.logistics)?.queryParams).toEqual(['orderId'])
    expect(findRoute(PAGE_PATHS.itemDetail)?.queryParams).toEqual(['itemId', 'skuId'])
    expect(findRoute(PAGE_PATHS.seckill)?.queryParams).toEqual(['actId'])
    expect(findRoute(PAGE_PATHS.orderList)?.queryParams).toEqual(['status', 'page', 'pageSize'])
    // P-08 可选页:重进时按 `taskId` 恢复任务(`pages/merchant/ocr/index.vue` 的 onLoad 读它),
    // 只锁「含」:以后若再加可选参数不必改这条断言
    expect(findRoute(PAGE_PATHS.merchantOcr)?.queryParams).toContain('taskId')
    expect(findRoute(PAGE_PATHS.shops)?.queryParams).toEqual([
      'keyword',
      'category',
      'minScore',
      'page',
      'pageSize',
    ])
  })
})

describe('路径与 URL 工具', () => {
  it('normalizePath 去掉 query 与 hash;findRoute 按路径命中', () => {
    expect(normalizePath('/pages/mine/index?x=1#top')).toBe('/pages/mine/index')
    expect(findRoute('/pages/mine/index?x=1')?.id).toBe('P-06')
    expect(findRoute('/pages/not-registered/index')).toBeUndefined()
    expect(isRegisteredRoute('/pages/shop/detail')).toBe(true)
    expect(isTabRoute('/pages/mine/index')).toBe(true)
    expect(isTabRoute('/pages/shop/detail')).toBe(false)
  })

  it('buildPageUrl 只拼非空参数并按契约名编码', () => {
    expect(buildPageUrl('/pages/rankings/index', { type: 'MERCHANT', listType: 'RED' })).toBe(
      '/pages/rankings/index?type=MERCHANT&listType=RED',
    )
    expect(buildPageUrl('/pages/shop/detail', { merchantId: 'mer 1' })).toBe(
      '/pages/shop/detail?merchantId=mer%201',
    )
    expect(buildPageUrl('/pages/mine/index', { empty: '', missing: undefined })).toBe(
      '/pages/mine/index',
    )
  })
})
