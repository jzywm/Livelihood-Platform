/**
 * `pageId` → 组件映射与统一占位页的单测（tasks 2.5、design.md D8）。
 *
 * 覆盖：注册表每条 pageId 要么命中组件、要么能被占位承接（逐条无缺口）；
 * 映射里的 pageId 必须都在注册表内；未实现页（`/suppliers/s_1` → S-19）取不到组件时占位可构造。
 *
 * `enable-shared-pages` 任务 1.2 补充 S-01 / S-02 / S-04 三条映射的具名断言
 * （对应 spec「注册表条目映射到页面组件且未映射回落唯一占位」的 Scenario「映射键都在注册表内」）：
 * 三条各自非 null、互不共用、重复取值复用同一懒加载对象，且**解析后与各自目标模块的具名导出同一引用**
 * （只断言「非 null + typeof object」时，把两条 import 对调也照样绿，故必须锁模块身份）。
 * 三条键在注册表内的交叉校验由「映射中的 pageId 全部存在于注册表」用例承担，本文件不做自证。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ROUTE_REGISTRY } from './registry'
import type { RouteEntry } from './registry'
import { MAPPED_PAGE_IDS, getPageComponent } from './pages'
import type { PageComponent } from './pages'
import { PagePlaceholder } from '../pages/PagePlaceholder'

afterEach(() => {
  cleanup()
})

function entryById(pageId: string): RouteEntry {
  const entry = ROUTE_REGISTRY.find((candidate) => candidate.pageId === pageId)
  if (entry === undefined) {
    throw new Error(`注册表缺少页面 ${pageId}`)
  }
  return entry
}

/**
 * React.lazy 的内部载荷（React 18.3.1 实装）：`_payload` 是 `{ _status, _result }`，
 * 未解析时 `_result` 是初始化函数、调用 `_init` 后变成 pending thenable，
 * 模块解析完成时 React 自己把 `{ default: 组件 }` 写回 `_result` 并置 `_status = 1`（Resolved）。
 */
interface LazyPayload {
  _status: number
  _result: unknown
}

/**
 * 取某个 `pageId` 映射里 lazy 组件**解析后的 default 导出**（用于锁定目标模块身份）。
 *
 * 为什么要读 React 内部字段：`lazy(() => import(...).then(...))` 的映射值只是一个 `{ $$typeof, _payload, _init }`
 * 对象，`getPageComponent` 的返回值和目标模块之间没有公开 API 可判定；只比较「非 null / typeof object」
 * 无法发现「S-01 的 import 被换成 S-04」这类错误。这里直接从 React 自己的解析缓存里取模块对象，
 * 再与测试侧 `await import(...)` 的具名导出做同一引用比对。
 *
 * 断言失败一律抛错（不用 `?.` 静默降级）：React 升级导致内部字段变化时本用例应显式红，而不是悄悄弱化。
 */
async function lazyExportOf(pageId: string): Promise<PageComponent> {
  const component = getPageComponent(pageId)
  if (component === null) {
    throw new Error(`${pageId} 未命中组件`)
  }
  const lazyComponent = component as unknown as {
    _init?: (payload: unknown) => unknown
    _payload?: LazyPayload
  }
  const payload = lazyComponent._payload
  if (typeof lazyComponent._init !== 'function' || payload === undefined) {
    throw new Error(`${pageId} 不是 React.lazy 组件，无法校验模块身份`)
  }
  try {
    // 未解析时 `_init` 抛出 pending thenable，await 它即等待模块解析（不需要额外渲染）
    await lazyComponent._init(payload)
  } catch (pending) {
    await pending
  }
  // React 在 thenable 的 then 回调里写回 `_result`：等回调落地而不是依赖固定 sleep
  for (let attempt = 0; attempt < 100 && payload._status !== 1; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  if (payload._status !== 1) {
    throw new Error(`${pageId} 的懒加载模块未在 1s 内解析`)
  }
  const module = (payload._result ?? {}) as { default?: PageComponent }
  if (module.default === undefined) {
    throw new Error(`${pageId} 的懒加载模块没有 default 导出`)
  }
  return module.default
}

describe('页面组件映射的唯一入口（tasks 2.5）', () => {
  it('注册表每条可路由 pageId 调用 getPageComponent 均不抛错（返回 null 合法）', () => {
    for (const entry of ROUTE_REGISTRY.filter((candidate) => candidate.path !== null)) {
      expect(() => getPageComponent(entry.pageId), `${entry.pageId} 取值抛错`).not.toThrow()
    }
  })

  it('映射中的 pageId 全部存在于注册表', () => {
    const registered = new Set(ROUTE_REGISTRY.map((entry) => entry.pageId))
    expect(MAPPED_PAGE_IDS.length).toBeGreaterThan(0)
    expect(new Set(MAPPED_PAGE_IDS).size).toBe(MAPPED_PAGE_IDS.length)
    for (const pageId of MAPPED_PAGE_IDS) {
      expect(registered.has(pageId), `映射里的 ${pageId} 不在注册表内`).toBe(true)
    }
  })

  it('已实现页面逐条命中组件：G-01 登录、G-03 首页、S-21 结算', () => {
    // 三个映射键各自返回非 null 的具名断言（不依赖「不抛错」这种弱证据）
    expect(getPageComponent('G-01'), 'G-01 登录页应有组件').not.toBeNull()
    expect(getPageComponent('G-03'), 'G-03 首页应有组件').not.toBeNull()
    expect(getPageComponent('S-21'), 'S-21 结算页应有组件').not.toBeNull()
    // G-01 与 G-03 是懒加载组件（各自独立 chunk），两键不得指向同一组件；S-21 复用静态结算占位
    expect(getPageComponent('G-01')).not.toBe(getPageComponent('G-03'))
    expect(getPageComponent('S-21')).not.toBe(getPageComponent('G-03'))
  })

  it('共享能力域三页已接入：S-01 / S-02 / S-04 各自非 null、互不共用且键都在注册表内', () => {
    const sharedPageIds = ['S-01', 'S-02', 'S-04'] as const
    const components = sharedPageIds.map((pageId) => getPageComponent(pageId))

    // ① 三条新映射各自返回非 null（具名断言，不依赖「不抛错」这种弱证据），
    //    且都是 React.lazy 返回的对象形态——路由 element 可直接挂载
    for (const [index, component] of components.entries()) {
      expect(component, `${sharedPageIds[index]} 应有页面组件`).not.toBeNull()
      expect(typeof component, `${sharedPageIds[index]} 应是可渲染组件`).toBe('object')
    }

    // ② 三页是三个独立映射项，映射值不得互相复用（也不得与 G-01 / G-03 / S-21 撞车）；
    //    分包由 tasks 3.1/3.2 的构建证据覆盖，单测只证明映射是三个不同条目
    expect(new Set(components).size, 'S-01 / S-02 / S-04 命中了同一个组件').toBe(
      sharedPageIds.length,
    )
    for (const pageId of sharedPageIds) {
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('G-01'))
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('G-03'))
      expect(getPageComponent(pageId)).not.toBe(getPageComponent('S-21'))
    }

    // ③ 映射是常量表：重复取值返回同一对象，不在每次调用时另建 lazy（否则每次渲染都会重新挂载）
    for (const pageId of sharedPageIds) {
      expect(getPageComponent(pageId), `${pageId} 重复取值返回了新对象`).toBe(
        getPageComponent(pageId),
      )
    }

    // ④ 映射的全量键精确为已知六条（与具名清单比对；不用 MAPPED_PAGE_IDS 自己的 toContain 自证）
    expect([...MAPPED_PAGE_IDS].sort()).toEqual(['G-01', 'G-03', 'S-01', 'S-02', 'S-04', 'S-21'])
    // ⑤ 三条键在注册表里都有可路由条目；「映射键全部存在于注册表」的交叉校验由前一条用例承担
    for (const pageId of sharedPageIds) {
      expect(entryById(pageId).path, `${pageId} 在注册表里没有可路由路径`).not.toBeNull()
    }
  })

  it('S-01 / S-02 / S-04 与各自目标模块的具名导出同一引用（锁定模块身份）', async () => {
    // 反向证据：只断言「非 null + typeof object」时，把 S-01 与 S-04 的 import 对调也照样绿。
    // 这里解析每个 lazy 的已加载模块，与对应页面模块的具名导出做同一引用比对（各比一次）。
    const shops = await import('../pages/ShopsPage')
    const shopDetail = await import('../pages/ShopDetailPage')
    const rankings = await import('../pages/RankingsPage')

    await expect(lazyExportOf('S-01'), 'S-01 应解析到 ShopsPage').resolves.toBe(shops.ShopsPage)
    await expect(lazyExportOf('S-02'), 'S-02 应解析到 ShopDetailPage').resolves.toBe(
      shopDetail.ShopDetailPage,
    )
    await expect(lazyExportOf('S-04'), 'S-04 应解析到 RankingsPage').resolves.toBe(
      rankings.RankingsPage,
    )

    // 交叉反向：任一映射都不得解析成另一页的组件（import 对调会被上面三条中的两条抓住）
    await expect(lazyExportOf('S-01')).resolves.not.toBe(shopDetail.ShopDetailPage)
    await expect(lazyExportOf('S-04')).resolves.not.toBe(shops.ShopsPage)
  })

  it('未登记的 pageId（含原型链键与边界写法）一律返回 null，不猜测也不抛错', () => {
    expect(getPageComponent('G-99')).toBeNull()
    expect(getPageComponent('')).toBeNull()
    expect(getPageComponent('__proto__')).toBeNull()
    expect(getPageComponent('constructor')).toBeNull()
    expect(getPageComponent('toString')).toBeNull()
    // 原型链上的其它可枚举/可调用成员同样不得被判为已登记
    expect(getPageComponent('hasOwnProperty')).toBeNull()
    expect(getPageComponent('valueOf')).toBeNull()
    // 边界写法：前导空格 / 大小写不同的都不是同一个 pageId，不得模糊匹配
    expect(getPageComponent(' S-01')).toBeNull()
    expect(getPageComponent('s-01')).toBeNull()
    // 非字符串键按未登记回落（调用方只会传 pageId 字符串，这里显式模拟异常输入）
    expect(getPageComponent(Symbol('S-01') as unknown as string)).toBeNull()
  })
})

describe('注册表每条 pageId 都有落点（无缺口，tasks 2.5 验证）', () => {
  it('逐条：命中组件，或由统一占位承接', () => {
    for (const entry of ROUTE_REGISTRY) {
      const component = getPageComponent(entry.pageId)
      if (component !== null) {
        // 普通组件是函数、React.lazy 是对象，两者都可作为路由 element
        expect(['function', 'object'], `${entry.pageId} 命中的组件不可渲染`).toContain(
          typeof component,
        )
        continue
      }
      // 未实现 → 占位必须能承接这一条（渲染不抛错，且展示该条的编号与名称）
      render(<PagePlaceholder entry={entry} />)
      expect(screen.getByTestId('page-placeholder')).toBeTruthy()
      expect(
        screen.getByRole('heading', { name: `${entry.pageId} ${entry.name}` }),
        `${entry.pageId} 占位标题不符`,
      ).toBeTruthy()
      cleanup()
    }
  })
})

describe('统一占位页 PagePlaceholder（design.md D8）', () => {
  it('展示页面编号、名称、里程碑与「本页尚未交付」说明', () => {
    render(<PagePlaceholder entry={entryById('S-19')} />)

    const placeholder = screen.getByTestId('page-placeholder')
    // 唯一占位以 aria-label 标记，可被无障碍查询定位
    expect(screen.getByLabelText('页面占位')).toBe(placeholder)
    expect(screen.getByRole('heading', { name: 'S-19 供应商主页' })).toBeTruthy()
    expect(screen.getByTestId('page-placeholder-milestone').textContent).toContain('M2')
    expect(placeholder.textContent).toContain('本页尚未交付')
    expect(placeholder.textContent).toContain('S-19')
    expect(placeholder.textContent).toContain('供应商主页')
  })

  it('不同里程碑的条目各自展示自己的阶段', () => {
    render(<PagePlaceholder entry={entryById('S-23')} />)
    expect(screen.getByTestId('page-placeholder-milestone').textContent).toContain('M3')
    expect(screen.getByRole('heading', { name: 'S-23 优质小店榜单' })).toBeTruthy()
  })
})

describe('未实现页回落占位而非全站兜底（tasks 2.5 验收）', () => {
  it('`/suppliers/s_1` 的条目为 S-19，取不到组件，占位数据可构造', () => {
    const entry = ROUTE_REGISTRY.find((candidate) => candidate.path === '/suppliers/:id')
    expect(entry, '/suppliers/:id 未在注册表登记').toBeDefined()
    const supplierEntry = entry ?? entryById('S-19')
    expect(supplierEntry.pageId).toBe('S-19')
    // 路由级回落实测由下一组（tasks 3.2）做，本组只保证占位可构造
    expect(getPageComponent(supplierEntry.pageId)).toBeNull()

    render(<PagePlaceholder entry={supplierEntry} />)
    expect(screen.getByTestId('page-placeholder')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'S-19 供应商主页' })).toBeTruthy()
    // 占位不是「页面不存在」：不复用 NotFoundPage 的文案
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    expect(screen.queryByLabelText('页面不存在')).toBeNull()
  })
})