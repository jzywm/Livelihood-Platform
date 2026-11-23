/**
 * 兜底页 `NotFoundPage` 单测(openspec refactor-pc-route-scope 任务 2.2,design.md D2)。
 *
 * 覆盖 spec「非 PC 承载路径呈现承载说明」的两个 Scenario:
 * - 命中非 PC 承载路径 → 承载说明(该能力由小程序端承载)+ 返回入口,MUST NOT 呈现「页面不存在」;
 * - 完全未登记的路径 → 仍为「页面不存在」,MUST NOT 误报为「由小程序端承载」。
 * 另加一条边界:已登记但**由 PC 承载**(`in-scope` / `base`)的路径同样不得被当成小程序承载
 * (判定只认 `outOfScopeRoute(path)`,design.md Risks 第 3 条)。
 *
 * 断言方式是「正反两面」都断:命中时不含不存在文案,未命中时不含承载说明,
 * 避免「两套文案同时出现」也能绿。承载路径与其名称取注册表事实,不另写字面量清单。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ROUTE_REGISTRY, outOfScopeRoute } from '../routes/registry'
import { NotFoundPage } from './placeholders'

afterEach(() => {
  cleanup()
})

/** 在指定地址渲染兜底页(兜底页按 `useLocation().pathname` 判定,故必须带 Router 上下文) */
function renderAt(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <NotFoundPage />
    </MemoryRouter>,
  )
}

describe('兜底页按注册表区分两种落空(tasks 2.2)', () => {
  it('命中非 PC 承载路径 /market:呈现承载说明与返回入口,且不出现「页面不存在」', () => {
    // 前置事实:本用例依赖 /market 在注册表里且交付归属为 out-of-scope(变更 tasks 2.2)
    const entry = outOfScopeRoute('/market')
    expect(entry, '/market 应为已登记的非 PC 承载路径').toBeDefined()
    expect(entry?.pageId).toBe('S-17')

    renderAt('/market')

    // 承载说明:标题 + 正文(正文逐字带上条目名称与「请在微信小程序中使用」)
    expect(screen.getByRole('heading', { name: '该能力由小程序端承载' })).toBeTruthy()
    expect(
      screen.getByText(`${entry?.name ?? ''} 不在 PC 交付面内，请在微信小程序中使用`),
    ).toBeTruthy()
    // 返回入口是站内链接(react-router 的 Link,指向工作台根),不是整页跳转的 <a>
    const back = screen.getByRole('link', { name: '返回工作台' })
    expect(back.getAttribute('href')).toBe('/')

    // 反向面:不得同时呈现全站兜底页
    expect(screen.queryByRole('heading', { name: '页面不存在' })).toBeNull()
    expect(screen.queryByLabelText('页面不存在')).toBeNull()
    expect(document.body.textContent).not.toContain('页面不存在')
  })

  it('完全未登记的路径:仍是「页面不存在」,且不出现承载说明', () => {
    const randomPath = '/no-such-page-2-2'
    // 前置事实:该路径确实不在注册表(也不是任何 out-of-scope 条目)
    expect(ROUTE_REGISTRY.some((candidate) => candidate.path === randomPath)).toBe(false)
    expect(outOfScopeRoute(randomPath)).toBeUndefined()

    renderAt(randomPath)

    // 既有兜底文案与语义保持原样
    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeTruthy()
    expect(screen.getByLabelText('页面不存在')).toBeTruthy()
    expect(screen.getByText('请检查地址,或从顶部切换到对应工作台。')).toBeTruthy()

    // 反向面:不得误报为小程序承载,也不得给出承载页才有的返回入口
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
    expect(screen.queryByText(/由小程序端承载/)).toBeNull()
    expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()
  })

  it('已登记但由 PC 承载的路径(/shops,base)不被当成小程序承载', () => {
    // 这条路径在真实路由树里会被正常渲染,兜底页不应命中;此处直接渲染兜底页验证判定口径:
    // 只有 out-of-scope 才算「由小程序端承载」,登记过但归属 PC 的路径不享受承载说明。
    expect(outOfScopeRoute('/shops')).toBeUndefined()

    renderAt('/shops')

    expect(screen.getByRole('heading', { name: '页面不存在' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '该能力由小程序端承载' })).toBeNull()
  })
})
