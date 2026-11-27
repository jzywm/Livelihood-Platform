/**
 * 画像不可用时的跨分区降级用例（openspec 变更 add-profile-management-page · 任务 4.1；
 * spec `platform-frontend-profile` Requirement「画像不可用时的页面降级」两个 Scenario：
 * 「接口失败显示错误态与重试」「失败不影响其他入口」；design.md D5「每个分区独立错误态与重试；
 * 画像接口失败时其余分区仍可用；MUST NOT 用本地常量冒充画像结论」）。
 *
 * 场景构造口径：
 * - 失败只打在**画像接口** `GET /profile/me` 上：用 MSW 的 `server.use(...)` 在本用例内覆盖这一条；
 * - `mocks/scenario.ts` 的 `error` 场景是**全局**开关（所有 profile 端点一起失败），无法表达
 *   「画像接口失败、其余分区仍可用」，所以这里不切全局场景，也不改 `mocks/**`；
 * - 其余端点仍由同一份 `mocks/handlers/profile.ts` 接住 —— 用例里不编造任何画像数据。
 *
 * 断言口径：
 * 1. 概览与数据源授权走同一条 `GET /profile/me`，两个分区各自给出错误提示 + 重试；
 * 2. 习惯 / 审计 / 信息流各自读自己的端点，画像接口失败时仍渲染出自己的真实内容；
 * 3. 五个分区 region 全部在场，即「个人中心其他入口仍可进入」。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http } from 'msw'
import { setupServer } from 'msw/node'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { handlers } from '../../../mocks/handlers'
import { apiPattern } from '../../../mocks/env'
import { fail } from '../../../mocks/envelope'
import { createQueryClient } from '../../../query/client'
import { ProfilePage } from '../../../pages/ProfilePage'

/** 冷启动与并行负载下首屏取数慢于 findBy 默认 1s，沿用仓库既有的 8s 窗口 */
const LAZY_TIMEOUT = { timeout: 8000 }

/** 本用例专属的联调 server：与页面用例同一份 handler，只在本文件内覆盖画像接口 */
const server = setupServer(...handlers)

/** 画像接口失败的专用文案：断言错误确实来自本用例覆盖的那条 URL，而不是别的失败 */
const PROFILE_ME_UNAVAILABLE = '画像服务暂时不可用：本用例仅让 /profile/me 失败'

beforeAll(() => {
  // 未登记的端点直接判错：本用例只允许调用 handler 已承接的 profile 端点
  server.listen({ onUnhandledRequest: 'error' })
})

afterEach(() => {
  cleanup()
  // 只覆盖当前用例，避免画像接口的失败泄漏给下一条
  server.resetHandlers()
})

afterAll(() => {
  server.close()
})

/** 挂载真实页面：查询客户端每例新建（retry: 0，不让自动重试掩盖错误态） */
function renderPage(): void {
  render(
    <MemoryRouter initialEntries={['/me/profile']}>
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <ProfilePage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

/** 按分区标题取 region（可访问名称 = 分区标题，父裁决 R2） */
const section = (title: string): Promise<HTMLElement> =>
  screen.findByRole('region', { name: title }, LAZY_TIMEOUT)

describe('画像接口失败：分区独立降级（任务 4.1，spec Scenario「失败不影响其他入口」）', () => {
  it('概览与数据源授权各自显示错误态与重试，习惯 / 审计 / 信息流仍渲染真实内容', async () => {
    // 只让画像接口失败；习惯 / 审计 / 信息流 / 引导的端点照常成功
    server.use(
      http.get(apiPattern('/profile/me'), () => fail(5000, PROFILE_ME_UNAVAILABLE)),
    )
    renderPage()

    // 1) 概览：错误提示 + 重试，失败原因确实来自画像接口；不展示任何画像结论
    const overview = await section('概览')
    const overviewBoundary = within(overview).getByTestId('profile-overview-data')
    await waitFor(() => expect(overviewBoundary.dataset.state).toBe('error'), LAZY_TIMEOUT)
    expect(within(overviewBoundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(overviewBoundary).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(within(overviewBoundary).getByText(PROFILE_ME_UNAVAILABLE)).toBeTruthy()
    expect(within(overview).queryByTestId('profile-overview-tags')).toBeNull()
    expect(within(overview).queryByRole('switch')).toBeNull()

    // 2) 数据源授权：同一条画像接口失败，独立出错误态与重试；不渲染六类来源
    const source = await section('数据源授权')
    const sourceBoundary = within(source).getByTestId('source-list')
    await waitFor(() => expect(sourceBoundary.dataset.state).toBe('error'), LAZY_TIMEOUT)
    expect(within(sourceBoundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(sourceBoundary).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(within(source).queryAllByTestId(/^source-row-/)).toHaveLength(0)

    // 3) 我的习惯：读自己的端点，成功态照常呈现六类习惯 + 十类因素
    const habits = await section('我的习惯')
    await within(habits).findByTestId('section-habits-habits', undefined, LAZY_TIMEOUT)
    expect(habits.querySelectorAll('[data-habit-type]')).toHaveLength(6)
    expect(habits.querySelectorAll('[data-factor-code]')).toHaveLength(10)
    expect(within(habits).queryByText('暂时无法获取')).toBeNull()

    // 4) 操作审计：成功态数据 + 翻页行都在
    const audit = await section('操作审计')
    const auditBoundary = within(audit).getByTestId('profile-audit')
    await waitFor(() => expect(auditBoundary.dataset.state).toBe('success'), LAZY_TIMEOUT)
    expect(within(auditBoundary).getAllByTestId('audit-action').length).toBeGreaterThan(0)
    expect(within(audit).getByTestId('profile-audit-page-info').textContent).toBe(
      '第 1 页 / 每页 5 条 / 共 6 条',
    )

    // 5) 信息流与引导：两个端点都成功，条目真实渲染
    const feeds = await section('信息流与引导')
    expect(await within(feeds).findAllByTestId('feed-item', undefined, LAZY_TIMEOUT)).toHaveLength(8)
    expect(
      await within(feeds).findAllByTestId('guidance-item', undefined, LAZY_TIMEOUT),
    ).toHaveLength(3)

    // 6) 「其他入口仍可进入」：五个分区（个人中心的五个入口）全部在场
    for (const testId of [
      'section-overview',
      'section-source',
      'section-habits',
      'section-audit',
      'section-feeds',
    ]) {
      expect(screen.getByTestId(testId)).toBeTruthy()
    }
  }, 30_000)
})