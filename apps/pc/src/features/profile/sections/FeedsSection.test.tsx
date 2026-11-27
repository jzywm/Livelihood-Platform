/**
 * 画像管理页 · 信息流与引导分区用例（openspec 变更 add-profile-management-page · 任务 3.5）。
 *
 * 判据来源：
 * - tasks 3.5「渲染 `GET /profile/feeds` 与 `GET /profile/guidance`，关闭个性化时显示通用标识；
 *   验证：个性化与通用两种状态用例通过」；
 * - design.md D2「个性化信息流与使用引导（`personalized` 标识）」、D3「复用既有 query keys」、
 *   D5「不伪造数据」；
 * - 契约 `services/profile/docs/openapi.yaml` 的 `FeedResult`（:830-854）与 `GuidanceResult`
 *   （:876-891）：`personalized=false` = 关闭个性化后回退通用信息流 / 角色通用引导。
 *
 * 数据来源纪律（tasks 5.2、design D6）：**复用** `mocks/handlers/profile.ts` 的同一份 handler，
 * 不在用例里另编信息流条目、引导步骤或画像结论。个性化开关是 handler 的模块级运行期状态，
 * 只有契约里的两个写操作能改它（`POST /profile/me/opt-out` 关、`PUT /profile/me` 的
 * `personalized=true` 开），因此用例经同一条请求通道（api-client 的 `request`）驱动它，
 * 不直接改 mock 内部变量；每个用例开头复位成「个性化开启」，用例之间不共享开关状态。
 *
 * 注：本沙箱跑不了 vitest（esbuild spawn EPERM，父 agent 在主会话代跑），
 * 用例照既有风格（access.test.tsx / acceptance.test.tsx 的 setupServer 口径）编写。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { profile as profileApi } from '@minsheng/api-client'
import { handlers } from '../../../mocks/handlers'
import { setMockScenario } from '../../../mocks/scenario'
import { createQueryClient } from '../../../query'
import { FeedsSection } from './FeedsSection'

/**
 * 本文件的联调 server：`setupServer(...handlers)` 在模块作用域构造，
 * `beforeAll` 启动、`afterAll` 关闭；只属于本文件，不跨文件共享实例（口径同 acceptance.test.tsx）。
 * `onUnhandledRequest: 'bypass'` 让与分区无关的端点（登录、健康检查等）照旧放过。
 */
const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
})

afterAll(() => {
  server.close()
})

/**
 * 查询超时：分区直接 import（非懒加载 chunk），首次冷启动仍可能慢于 findBy 默认的 1s，
 * 取 acceptance.test.tsx 同款 8s 窗口，避免并行负载下 flaky。
 */
const QUERY_TIMEOUT = { timeout: 8000 }

/** 单条用例上限：并行全量跑测时请求 + MSW 首命中的合计可能超过默认窗口（沿 OverviewSection.test 口径） */
const CASE_TIMEOUT = 20_000

/**
 * 复位 handler 的个性化开关（`personalizedEnabled`，profile.ts:100）：
 * 只用契约声明的写操作改它 —— 关闭走 `POST /profile/me/opt-out`，
 * 开启走 `PUT /profile/me` 的 `personalized=true`（openapi.yaml:527-532 明示该字段的语义）。
 * 这样「个性化 / 通用」两种状态都由同一份 handler 产出，用例不注入假数据。
 *
 * `personalized` 是契约已声明、生成物 `ProfileUpdateRequest` 尚未含的字段（与
 * `mocks/handlers/profile.ts:90-91` 同一处缺口），故这里用一次显式收窄而不是改生成物。
 */
const setPersonalized = async (enabled: boolean): Promise<void> => {
  if (enabled) {
    const body = { personalized: true } as unknown as Parameters<typeof profileApi.updateMe>[0]
    await profileApi.updateMe(body)
    return
  }
  await profileApi.optOutMe()
}

/** 渲染分区：每次新查询客户端（关自动重试），避免用例之间共享缓存 */
const renderSection = () =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      {/* 引导条目含契约 `targetRoute` 的入口，用 MemoryRouter 提供路由环境 */}
      <MemoryRouter>
        <FeedsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  )

/** 取第 index 条节点；缺失即抛出可读原因（代替非空断言，保持 strict 下的类型收窄） */
const itemAt = (nodes: readonly HTMLElement[], index: number): HTMLElement => {
  const node = nodes[index]
  if (node === undefined) throw new Error(`未渲染第 ${String(index)} 条节点（共 ${String(nodes.length)} 条）`)
  return node
}

beforeEach(async () => {
  // 每个用例从「个性化开启」出发：handler 的开关是运行期状态，不复位会跨用例泄漏
  await setPersonalized(true)
})

afterEach(() => {
  cleanup()
  // 联调场景复位（success）：场景值存在 localStorage，不复位会跨用例泄漏成 slow / error
  setMockScenario(null)
})

describe('信息流与引导分区（任务 3.5：个性化状态由契约 personalized 驱动）', () => {
  it('个性化开启：信息流与引导按契约逐条渲染，且不出现通用标识', async () => {
    renderSection()

    // 分区骨架：标题只有一处（父裁决 R2：外层标题由分区组件提供一次，页面不重复）
    expect(screen.getByTestId('section-feeds')).toBeTruthy()
    expect(screen.getAllByRole('heading', { name: '信息流与引导' })).toHaveLength(1)

    // 信息流：契约 `FeedResult.list` 全量渲染（缺省页大小 20，mock 8 条 → 8 条）
    const feeds = await screen.findAllByTestId('feed-item', undefined, QUERY_TIMEOUT)
    expect(feeds).toHaveLength(8)
    // 类型与顺序即接口返回序（页面不重排、不筛选），六类 `FeedType` 全覆盖
    expect(feeds.map((item) => item.dataset.feedType)).toEqual([
      'TRAINING',
      'JOB',
      'POLICY',
      'SERVICE',
      'AGE_CARE',
      'INDUSTRY',
      'JOB',
      'TRAINING',
    ])

    // 第 1 条逐项断言 title / type / summary / publishedAt（东八区，经 shared 的 formatDateTime）
    const first = itemAt(feeds, 0)
    expect(first.dataset.feedId).toBe('feed_8f7e6d5c4b3a')
    expect(first.dataset.feedType).toBe('TRAINING')
    expect(within(first).getByTestId('feed-type').textContent).toBe('培训')
    expect(within(first).getByText('健康证到期提醒：您的健康证将于 30 天后到期')).toBeTruthy()
    expect(within(first).getByText('请及时办理换证')).toBeTruthy()
    expect(within(first).getByText('2026-09-01 16:00:00')).toBeTruthy()

    // 第 2 条换一组具体值，证明逐条映射（不是只渲染首条）
    const second = itemAt(feeds, 1)
    expect(second.dataset.feedId).toBe('feed_7e6d5c4b3a29')
    expect(second.dataset.feedType).toBe('JOB')
    expect(within(second).getByTestId('feed-type').textContent).toBe('招工')
    expect(within(second).getByText('附近 3 家企业发布食材采购岗位')).toBeTruthy()
    expect(within(second).getByText('按职业与履历匹配的招工信息')).toBeTruthy()
    expect(within(second).getByText('2026-09-02 09:30:00')).toBeTruthy()

    // 条目数取契约 `total`（不是用当前页长度冒充总数）
    expect(screen.getByTestId('feeds-total').textContent).toBe('共 8 条')

    // 使用引导同时渲染（契约 `GuidanceResult.items` 3 条）
    expect(await screen.findAllByTestId('guidance-item', undefined, QUERY_TIMEOUT)).toHaveLength(3)

    // 反向断言：个性化开启时**不出现**通用标识（两种状态只差这一个标识）
    expect(screen.queryByTestId('feeds-general-notice')).toBeNull()
    expect(screen.queryByTestId('guidance-general-notice')).toBeNull()
    expect(screen.queryByText('通用内容')).toBeNull()
  }, CASE_TIMEOUT)

  it('关闭个性化：出现通用标识，且信息流与引导仍完整渲染（不得整块消失）', async () => {
    // 经契约写操作关闭个性化 → 后续读接口的 personalized 变为 false（handler 与真实后端同口径）
    await setPersonalized(false)
    renderSection()

    // 信息流通用标识：契约 `FeedResult.personalized=false` 的唯一依据
    const feedsNotice = await screen.findByTestId('feeds-general-notice', undefined, QUERY_TIMEOUT)
    expect(feedsNotice.textContent).toContain('通用内容')
    expect(feedsNotice.textContent).toContain('信息流回退通用信息流')

    // 信息流不得整块消失：条目、首条内容、契约 total 都还在
    const feeds = await screen.findAllByTestId('feed-item', undefined, QUERY_TIMEOUT)
    expect(feeds).toHaveLength(8)
    expect(screen.getByText('健康证到期提醒：您的健康证将于 30 天后到期')).toBeTruthy()
    expect(screen.getByText('请及时办理换证')).toBeTruthy()
    expect(screen.getByTestId('feeds-total').textContent).toBe('共 8 条')

    // 不是空态、也不是错误态（关闭个性化不等于没有内容）
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()

    // 引导通用标识与引导条目：契约 `GuidanceResult.personalized=false` 回退角色通用引导
    const guidanceNotice = await screen.findByTestId(
      'guidance-general-notice',
      undefined,
      QUERY_TIMEOUT,
    )
    expect(guidanceNotice.textContent).toContain('通用内容')
    expect(guidanceNotice.textContent).toContain('使用引导回退角色通用引导')
    expect(await screen.findAllByTestId('guidance-item', undefined, QUERY_TIMEOUT)).toHaveLength(3)
  }, CASE_TIMEOUT)

  it('两种状态同一组件、同一数据源，差异只由契约 personalized 派生', async () => {
    // 状态 A：个性化开启（beforeEach 已复位）
    const personalized = renderSection()
    const feedsA = screen.queryAllByTestId('feed-item')
    expect(feedsA).toHaveLength(0) // 未渲染前为空，避免下面比较到陈旧节点
    const feedTextsA = (
      await screen.findAllByTestId('feed-item', undefined, QUERY_TIMEOUT)
    ).map((node) => node.textContent)
    const guidanceTextsA = (
      await screen.findAllByTestId('guidance-item', undefined, QUERY_TIMEOUT)
    ).map((node) => node.textContent)
    expect(feedTextsA).toHaveLength(8)
    expect(guidanceTextsA).toHaveLength(3)
    expect(screen.queryByTestId('feeds-general-notice')).toBeNull()
    expect(screen.queryByTestId('guidance-general-notice')).toBeNull()
    personalized.unmount()

    // 状态 B：同一组件、同一 handler，只把契约开关翻到关闭
    await setPersonalized(false)
    renderSection()
    expect(await screen.findByTestId('feeds-general-notice', undefined, QUERY_TIMEOUT)).toBeTruthy()
    expect(await screen.findByTestId('guidance-general-notice', undefined, QUERY_TIMEOUT)).toBeTruthy()

    // 数据逐条一致：正文文本完全不变，多出来的只有 personalized=false 派生的通用标识
    expect(screen.getAllByTestId('feed-item').map((node) => node.textContent)).toEqual(feedTextsA)
    expect(screen.getAllByTestId('guidance-item').map((node) => node.textContent)).toEqual(
      guidanceTextsA,
    )
  }, CASE_TIMEOUT)

  it('使用引导逐项断言契约字段：guidanceId / title / steps / targetRoute', async () => {
    renderSection()

    const items = await screen.findAllByTestId('guidance-item', undefined, QUERY_TIMEOUT)
    expect(items).toHaveLength(3)
    // guidanceId 与顺序逐条取契约值（页面不改写、不重排）
    expect(items.map((node) => node.dataset.guidanceId)).toEqual([
      'gd_8f7e6d5c4b3a',
      'gd_7e6d5c4b3a29',
      'gd_6d5c4b3a2918',
    ])

    // 第 1 条：title + 三步 steps + targetRoute（可见入口与 href 都等于契约值）
    const first = itemAt(items, 0)
    expect(within(first).getByText('新手开店三步走')).toBeTruthy()
    expect(within(first).getAllByTestId('guidance-step').map((node) => node.textContent)).toEqual([
      '第一步：完成证照核验',
      '第二步：上架首批商品',
      '第三步：开通收款与对账',
    ])
    const firstTarget = within(first).getByTestId('guidance-target')
    expect(firstTarget.dataset.targetRoute).toBe('/manage/shop')
    expect(firstTarget.getAttribute('href')).toBe('/manage/shop')
    expect(firstTarget.textContent).toBe('按引导前往')

    // 第 2 条：不同主题、两步、另一个目标路由（证明 targetRoute 逐条来自契约）
    const second = itemAt(items, 1)
    expect(within(second).getByText('高频功能直达')).toBeTruthy()
    expect(within(second).getAllByTestId('guidance-step').map((node) => node.textContent)).toEqual([
      '一键进入代付',
      '一键开票与对账',
    ])
    expect(within(second).getByTestId('guidance-target').dataset.targetRoute).toBe('/manage/payroll')

    // 第 3 条：异常提醒的步骤即一句提示，原样渲染
    const third = itemAt(items, 2)
    expect(within(third).getByText('异常行为提醒')).toBeTruthy()
    expect(
      within(third).getByText('检测到连续两期欠薪风险，请核对代付计划'),
    ).toBeTruthy()
  }, CASE_TIMEOUT)
})

describe('信息流与引导接口失败：独立错误态与重试（任务 4.1，spec Scenario「接口失败显示错误态与重试」）', () => {
  it('两个读接口失败：各自给出错误提示与重试，且不渲染任何条目或通用标识', async () => {
    setMockScenario('error')
    renderSection()

    const feedsBoundary = await screen.findByTestId('feeds-list', undefined, QUERY_TIMEOUT)
    const guidanceBoundary = await screen.findByTestId('guidance-list', undefined, QUERY_TIMEOUT)
    await waitFor(() => {
      expect(feedsBoundary.dataset.state).toBe('error')
      expect(guidanceBoundary.dataset.state).toBe('error')
    }, QUERY_TIMEOUT)

    // 错误提示（「加载失败」）+ 各自的重试按钮
    expect(within(feedsBoundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(guidanceBoundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(feedsBoundary).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(within(guidanceBoundary).getByRole('button', { name: '重试' })).toBeTruthy()

    // 反向证据：没有伪造的信息流条目、引导条目或「共 N 条」结论
    expect(screen.queryAllByTestId('feed-item')).toHaveLength(0)
    expect(screen.queryAllByTestId('guidance-item')).toHaveLength(0)
    expect(screen.queryByTestId('feeds-total')).toBeNull()
    // personalized 未知时不得渲染任何「通用 / 个性化」结论
    expect(screen.queryByTestId('feeds-general-notice')).toBeNull()
    expect(screen.queryByTestId('guidance-general-notice')).toBeNull()
    // 分区本体与两个块标题仍在：失败不拖垮分区结构
    expect(screen.getByTestId('section-feeds')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '信息流' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '使用引导' })).toBeTruthy()
  }, CASE_TIMEOUT)
})