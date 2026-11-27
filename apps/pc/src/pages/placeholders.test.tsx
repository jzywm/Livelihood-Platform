/**
 * 兜底页 `NotFoundPage` 单测(openspec refactor-pc-route-scope 任务 2.2,design.md D2;
 * 交付面收缩后按 trim-pc-to-delivered-scope 任务 1.5 改写)。
 *
 * 关闭态(开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 现值为 `false`,spec
 * platform-frontend-routing「非 PC 承载路径呈现承载说明」已被 REMOVED 条目取代):
 * - 已登记的非 PC 承载路径(`delivery === 'out-of-scope'`)与完全未登记的路径**同语义**落
 *   「页面不存在」:同一个可访问名称、同一段说明,MUST NOT 出现承载说明;
 * - 注册表数据与 `outOfScopeRoute` 保留(design D3):判定函数仍可用,只是消费点被开关关闭。
 *
 * 恢复态(承说明分支保留代码,Switch 改 `true` 即恢复):用模块替身把开关置 true 后
 * 重新导入本模块,验证原口径仍完整——承载说明 + 返回入口,且不出现「页面不存在」。
 * 两种态分别断言「正反两面」,避免两套文案同时出现也能绿。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ROUTE_REGISTRY, outOfScopeRoute } from '../routes/registry'
import { NotFoundPage } from './placeholders'

afterEach(() => {
  cleanup()
})

/** 在指定地址渲染兜底页(兜底页按 `useLocation().pathname` 判定,故必须带 Router 上下文) */
function renderAt(path: string, Page: typeof NotFoundPage = NotFoundPage): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Page />
    </MemoryRouter>,
  )
}

/** 未登记路径:注册表里没有任何条目的地址(用字面量模拟用户在地址栏敲地址) */
const UNREGISTERED_PATH = '/no-such-page-2-2'

describe('关闭态:承载说明下线,已登记的非 PC 承载路径同落「页面不存在」(任务 1.5)', () => {
  it('/market(S-17)仍登记为 out-of-scope,但直达呈现「页面不存在」而非承载说明', () => {
    // 前置事实:注册表数据保留、`outOfScopeRoute` 仍可用(design D3:只摘消费点,不删数据)
    const entry = outOfScopeRoute('/market')
    expect(entry, '/market 仍应是已登记的非 PC 承载路径').toBeDefined()
    expect(entry?.pageId).toBe('S-17')

    renderAt('/market')

    // 与未登记路径同语义:同一个可访问名称 + 同一段说明 + 同一个结果卡(testid 同源)
    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeTruthy()
    expect(screen.getByLabelText('页面不存在')).toBeTruthy()
    expect(screen.getByTestId('not-found-page')).toBeTruthy()
    expect(screen.getByText('请检查地址,或从顶部切换到对应工作台。')).toBeTruthy()

    // 承载说明整块不执行:testid / 标题 / 说明文案 / 返回工作台入口都不在
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
    expect(screen.queryByText(/由小程序端承载/)).toBeNull()
    expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()
  })

  it('完全未登记的路径:同样「页面不存在」,两条路径的判定结果一致', () => {
    expect(ROUTE_REGISTRY.some((candidate) => candidate.path === UNREGISTERED_PATH)).toBe(false)
    expect(outOfScopeRoute(UNREGISTERED_PATH)).toBeUndefined()

    renderAt(UNREGISTERED_PATH)

    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeTruthy()
    expect(screen.getByLabelText('页面不存在')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
    expect(screen.queryByTestId('out-of-scope-notice')).toBeNull()
  })

  it('已登记但由 PC 承载的路径(/shops,base)不被当成小程序承载', () => {
    // 这条路径在真实路由树里会被正常渲染,兜底页不应命中;此处直接渲染兜底页验证判定口径
    expect(outOfScopeRoute('/shops')).toBeUndefined()

    renderAt('/shops')

    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
  })
})

describe('恢复态:承载说明分支保留,开关打开即恢复原口径(任务 1.5)', () => {
  afterEach(() => {
    vi.doUnmock('../features/home/offScopeEntries')
    vi.resetModules()
  })

  it('开关置 true 时 /market 重新呈现承载说明与返回入口,且不出现「页面不存在」', async () => {
    vi.resetModules()
    vi.doMock('../features/home/offScopeEntries', () => ({
      PC_CONSUMER_OFFSCOPE_ENTRIES: true,
    }))
    const { NotFoundPage: RestoredNotFoundPage } = await import('./placeholders')

    const entry = outOfScopeRoute('/market')
    expect(entry?.pageId).toBe('S-17')

    renderAt('/market', RestoredNotFoundPage)

    expect(screen.getByTestId('out-of-scope-notice')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '该能力由小程序端承载' })).toBeTruthy()
    expect(
      screen.getByText(`${entry?.name ?? ''} 不在 PC 交付面内，请在微信小程序中使用`),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回工作台' }).getAttribute('href')).toBe('/')

    // 反向面:不得同时呈现全站兜底页
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    expect(screen.queryByTestId('not-found-page')).toBeNull()
    expect(document.body.textContent).not.toContain('页面不存在')
  })
})