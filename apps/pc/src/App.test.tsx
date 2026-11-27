import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Role } from '@minsheng/shared'
import { useSessionStore } from './stores/sessionStore'
import App from './App'

// 入口挂载用例不渲染真实 App:它只验证 main.tsx 用 createRoot 把 App 挂到 #root,
// 不必为 antd ConfigProvider + CSS-in-JS + Router + 数据层的首次主题注入付代价。
vi.mock('./App', async () => {
  const React = await import('react')
  return {
    default: () => React.createElement('div', { 'data-testid': 'app-stub' }),
  }
})

afterEach(() => {
  cleanup()
  // logout 同时清 shared auth 与 store 镜像(角色集合 / 主角色 / 角色加载态)
  useSessionStore.getState().logout()
  vi.doUnmock('@minsheng/ui')
  vi.resetModules()
})

describe('App', () => {
  it('以路由树渲染全局外壳与 G-03 首页骨架', async () => {
    // / 已挂 RequireAuth 守卫(任务 2.1,spec「首页访问与鉴权引导」):经会话 store 登录,
    // 令牌与角色集合同时落库(守卫按集合判定,空集合 + 加载结束会被判无权限)
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.CONSUMER],
      primaryRole: Role.CONSUMER,
    })
    const { default: ActualApp } = await vi.importActual<{ default: typeof App }>('./App')

    render(<ActualApp />)

    // 新外壳(tasks 2.1):AppHeader 顶栏(banner)与全应用唯一的侧边导航取代旧顶部导航;
    // 场景切换器依赖角色镜像,不在此用例断言
    expect(screen.getByRole('banner')).toBeTruthy()
    expect(screen.getAllByRole('navigation', { name: '侧边导航' })).toHaveLength(1)
    // 首页是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认的 1s 窗口(沿 router.test 口径)
    expect(
      await screen.findByRole('heading', { name: '石家庄 · 民生甄选' }, { timeout: 180_000 }),
    ).toBeTruthy()
    // 用例级超时 240s + findBy 180s:本用例经 vi.importActual 重实例化全真实模块图
    // (react/antd/router/查询层)再叠加首页懒加载链。实测:单独跑 ~18.5s;全量并行(79 文件)
    // 叠加覆盖率插桩后需 104s+ 才完成——**是本机负载与插桩开销,不是渲染失败**(单独跑全绿)。
    // 故把预算给足;快机上仍为秒级,不影响任何断言强度。
  }, 240_000)

  it('入口文件把应用挂载到 #root', async () => {
    // 令牌注入由 packages/ui 自己的用例覆盖(含真实 UiThemeProvider);此处替成透传,
    // 让本条只承担 main.tsx createRoot → #root 的挂载职责。
    // 用例级 30_000 的依据:本机默认 5000ms 曾在此条超时——负载下 `import('./main')` 重实例化
    // 整个应用模块图(react/antd/router/查询层)本身就能吃掉数秒,默认 5s 先于挂载判据到期。
    // 只放大用例窗口,等待判据仍是 #root 内出现 app-stub 的精确 DOM 断言,未见即红。
    vi.resetModules()
    vi.doMock('@minsheng/ui', async () => {
      const React = await import('react')
      return {
        UiThemeProvider: ({ children }: { children?: ReactNode }) =>
          React.createElement(React.Fragment, null, children),
      }
    })

    document.body.innerHTML = '<div id="root"></div>'

    await import('./main')

    await waitFor(() => {
      expect(document.getElementById('root')!.querySelector('[data-testid="app-stub"]')).not.toBeNull()
    })
  }, 30_000)
})
