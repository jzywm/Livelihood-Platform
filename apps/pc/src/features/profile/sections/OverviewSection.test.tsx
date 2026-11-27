/**
 * 画像管理页 · 概览分区用例（openspec 变更 add-profile-management-page · 任务 2.1~2.4；
 * spec `platform-frontend-profile` 的两个 Scenario：「关闭个性化后状态与说明同步」「删除需二次确认」；
 * design.md D3 / D4 / D5）。
 *
 * 取数与写操作**复用 G2 落地的同一份 MSW handler**（`mocks/handlers/profile.ts`，任务 5.2），
 * 用例里不另编画像数据：
 * - 页面发的是真实 `@minsheng/api-client` 端点函数，经 axios 被 `setupServer(...handlers)` 接住；
 * - 请求证据来自 MSW 的 `request:start` 事件（方法 + 路径 + 请求体），不 mock 端点函数，
 *   因此「有没有发请求」「请求体是什么」都是端到端事实；
 * - 个性化开关与六类来源授权是 handler 里的运行期状态：本文件 `beforeEach` 先经
 *   `PUT /profile/me`（契约的重新开启路径）把开关复位为 ENABLED，再清空请求记录，
 *   保证用例间互不泄漏。
 *
 * 覆盖：
 * 1. 概览字段：脱敏标签、来源与授权状态、个性化开关、「最近更新」文案；
 * 2. 关闭个性化：POST /profile/me/opt-out + 回退说明 + profile.listMe 重取；
 * 3. 开启个性化：PUT /profile/me（personalized=true）+ 状态切回（契约事实，见交付 DEVIATION）；
 * 4. 删除取消：弹窗含「30 天」，取消后**没有任何 DELETE 请求**（关键反向证据）；
 * 5. 删除确认：DELETE /profile/me + 随后重取 + 成功提示；
 * 6. 修改主动完善：PUT /profile/me 请求体含兴趣 / 职业 / 城市 + 成功后重取。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { profile } from '@minsheng/api-client'
import { handlers } from '../../../mocks/handlers'
import { setMockScenario } from '../../../mocks/scenario'
import { createQueryClient } from '../../../query/client'
import { OverviewSection } from './OverviewSection'

/** 并行跑测时懒加载链与 MSW 首次命中都慢于 findBy 默认的 1s 窗口（沿 access.test 的 LAZY_TIMEOUT 口径） */
const LAZY_TIMEOUT = { timeout: 8000 }
/** 单条用例上限：并行负载下请求 + 重取 + 弹窗动画合计可能超过默认 5s */
const CASE_TIMEOUT = 20_000

/** 本文件专属的联调 server：不进全局 setup，也不跨文件共享实例 */
const server = setupServer(...handlers)

/** 一条被 MSW 接住的请求；请求体在事件里同步 clone，断言时再 await */
interface CapturedRequest {
  readonly method: string
  readonly pathname: string
  readonly body: Promise<unknown>
}

const captured: CapturedRequest[] = []

/**
 * `request:start` 在 handler 执行前、请求体被消费前触发：此刻 clone 才能读到请求体。
 * 不用 `request:match`：那时 MSW 已读过请求体，clone 会抛错并把请求打成 500（实测）。
 */
function captureStartedRequest({ request }: { request: Request }): void {
  const body = request
    .clone()
    .text()
    .then((text) => (text === '' ? null : (JSON.parse(text) as unknown)))
    .catch(() => null)
  captured.push({
    method: request.method.toUpperCase(),
    pathname: new URL(request.url).pathname,
    body,
  })
}

/** 按方法 + 路径取本用例发出的请求（顺序即发出顺序） */
function requestsTo(method: string, pathname: string): CapturedRequest[] {
  return captured.filter((entry) => entry.method === method && entry.pathname === pathname)
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
  server.events.on('request:start', captureStartedRequest)
})

afterAll(() => {
  server.events.removeListener('request:start', captureStartedRequest)
  server.close()
})

/**
 * 把 handler 里的个性化开关复位为 ENABLED。
 * 契约里重新开启是 `PUT /profile/me` 的 `personalized=true`（openapi.yaml:527-532），
 * 与 handler 的写回口径一致；这里发真实请求而不是直接改 handler 的模块状态，
 * 保证用例前置条件也走同一份联调数据。
 */
async function resetPersonalized(): Promise<void> {
  const body = { personalized: true } as unknown as Parameters<typeof profile.updateMe>[0]
  await profile.updateMe(body)
}

beforeEach(async () => {
  await resetPersonalized()
  // 复位请求本身不算用例证据：清空后再渲染被测组件
  captured.length = 0
})

afterEach(() => {
  cleanup()
  // 场景值存在 localStorage：不复位会跨用例泄漏成 error / slow
  setMockScenario(null)
})

/** 渲染分区并等到成功态（概览内容出现） */
async function renderOverview(): Promise<void> {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <OverviewSection />
    </QueryClientProvider>,
  )
  await screen.findByTestId('profile-overview', {}, LAZY_TIMEOUT)
}

/** 渲染分区但不假设成功（错误态用例用） */
function mountOverview(): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <OverviewSection />
    </QueryClientProvider>,
  )
}

/** 分区本体：可访问名称 = 分区标题（父裁决 R2） */
const overviewRegion = (): HTMLElement => screen.getByRole('region', { name: '概览' })

describe('概览呈现（任务 2.1）', () => {
  it('渲染脱敏标签、来源与授权状态、个性化开关与「最近更新」文案', async () => {
    await renderOverview()

    // 最近更新时间：契约 UTC 时间按东八区展示（@minsheng/shared 的统一口径）
    const updatedAt = screen.getByTestId('profile-overview-updated-at')
    expect(updatedAt.textContent).toBe('最近更新：2026-09-16 10:00:00')

    // 脱敏标签：维度 + 值 + 来源三件套，值逐字取 handler 的契约形状数据
    const tags = screen.getByTestId('profile-overview-tags')
    expect(within(tags).getByText('年龄段')).toBeTruthy()
    expect(within(tags).getByText('36~50')).toBeTruthy()
    expect(within(tags).getByText('职业')).toBeTruthy()
    expect(within(tags).getByText('餐饮经营者')).toBeTruthy()
    expect(within(tags).getByText('来源：实名')).toBeTruthy()
    // 每个标签都带脱敏标记：页面只展示接口返回值，不二次加工
    expect(tags.querySelector('li')?.getAttribute('data-masked')).toBe('true')
    // 评论来源未授权（handler 初始口径）：该来源的标签不进入读路径
    expect(within(tags).queryByText('评论倾向')).toBeNull()

    // 来源与授权状态：六类全列，状态逐项对齐 handler 的授权口径
    const sources = screen.getByTestId('profile-overview-sources')
    expect(sources.querySelectorAll('li')).toHaveLength(6)
    const realname = sources.querySelector('[data-source="REALNAME"]')
    expect(realname?.textContent).toContain('实名')
    expect(realname?.textContent).toContain('已授权')
    expect(realname?.getAttribute('data-authorized')).toBe('true')
    const review = sources.querySelector('[data-source="REVIEW"]')
    expect(review?.textContent).toContain('评论')
    expect(review?.textContent).toContain('未授权')
    expect(review?.getAttribute('data-authorized')).toBe('false')

    // 个性化开关：初值取读接口的 authStatus
    const personalized = screen.getByRole('switch', { name: '个性化推荐' })
    expect(personalized.getAttribute('aria-checked')).toBe('true')
    expect(personalized.textContent).toBe('已开启')

    // 页面只取一次画像：不重复请求、不自行造数据
    expect(requestsTo('GET', '/profile/me')).toHaveLength(1)
  }, CASE_TIMEOUT)
})

describe('关闭 / 开启个性化（任务 2.2）', () => {
  it('关闭个性化：POST /profile/me/opt-out，说明推荐回退通用规则且价格不变，并失效重取 profile.listMe', async () => {
    await renderOverview()
    const readsBefore = requestsTo('GET', '/profile/me').length

    fireEvent.click(screen.getByRole('switch', { name: '个性化推荐' }))

    // 关闭走契约的 opt-out 端点
    await waitFor(
      () => expect(requestsTo('POST', '/profile/me/opt-out')).toHaveLength(1),
      LAZY_TIMEOUT,
    )

    // 开关变关：状态来自失效后的重取，不是本地乐观更新（design.md D3）
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: '个性化推荐' }).getAttribute('aria-checked')).toBe(
        'false',
      )
    }, LAZY_TIMEOUT)

    // 说明文案：逐字取 tasks 2.2 的「推荐回退通用规则、价格不变」
    const notice = screen.getByTestId('profile-personalized-notice')
    expect(notice.textContent).toContain('推荐回退通用规则')
    expect(notice.textContent).toContain('价格不变')

    // profile.listMe 被失效并重新取数
    await waitFor(
      () => expect(requestsTo('GET', '/profile/me').length).toBeGreaterThan(readsBefore),
      LAZY_TIMEOUT,
    )
  }, CASE_TIMEOUT)

  it('开启个性化：按契约发 PUT /profile/me（personalized=true），状态切回开启', async () => {
    // 前置：经同一份 handler 进入关闭态（opt-out 只负责关闭，契约如此）
    await profile.optOutMe()
    captured.length = 0

    await renderOverview()
    expect(screen.getByRole('switch', { name: '个性化推荐' }).getAttribute('aria-checked')).toBe(
      'false',
    )

    fireEvent.click(screen.getByRole('switch', { name: '个性化推荐' }))

    await waitFor(() => expect(requestsTo('PUT', '/profile/me')).toHaveLength(1), LAZY_TIMEOUT)
    const body = await requestsTo('PUT', '/profile/me')[0]?.body
    expect(body).toMatchObject({ personalized: true })

    await waitFor(() => {
      expect(screen.getByRole('switch', { name: '个性化推荐' }).getAttribute('aria-checked')).toBe(
        'true',
      )
    }, LAZY_TIMEOUT)
    // 开启后不再展示回退说明
    expect(screen.queryByTestId('profile-personalized-notice')).toBeNull()
  }, CASE_TIMEOUT)
})

describe('删除画像需二次确认（任务 2.3，spec Scenario「删除需二次确认」）', () => {
  it('点删除弹出二次确认并展示 30 天清理期限，取消时没有任何 DELETE 请求', async () => {
    await renderOverview()

    fireEvent.click(screen.getByRole('button', { name: '删除画像' }))

    const dialog = await screen.findByRole('dialog', {}, LAZY_TIMEOUT)
    expect(dialog.textContent).toContain('30 天')
    expect(dialog.textContent).toContain('清理衍生数据')
    // 打开弹窗只是确认入口，本身不发删除请求
    expect(requestsTo('DELETE', '/profile/me')).toHaveLength(0)

    // antd 会在两个汉字的按钮文案中间插入空格（「取 消」），按正则匹配可访问名称
    fireEvent.click(within(dialog).getByRole('button', { name: /取\s*消/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), LAZY_TIMEOUT)

    // 关键反向证据：取消后依然一次 DELETE 都没有
    expect(requestsTo('DELETE', '/profile/me')).toHaveLength(0)
    // 页面仍停在概览，未出现删除成功提示（取消不改变任何状态）
    expect(screen.queryByTestId('profile-overview-delete-notice')).toBeNull()
  }, CASE_TIMEOUT)

  it('确认删除：发出 DELETE /profile/me，随后重取画像并给成功提示', async () => {
    await renderOverview()
    const readsBefore = requestsTo('GET', '/profile/me').length

    fireEvent.click(screen.getByRole('button', { name: '删除画像' }))
    const dialog = await screen.findByRole('dialog', {}, LAZY_TIMEOUT)
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }))

    await waitFor(
      () => expect(requestsTo('DELETE', '/profile/me')).toHaveLength(1),
      LAZY_TIMEOUT,
    )

    // tasks 2.3 的「刷新」口径（父裁决 R11 二选一：停留当前页 + 成功提示 + 失效重取）：
    // 不假设删除后能读回空画像，只断言删除后确实重新取了画像
    await waitFor(
      () => expect(requestsTo('GET', '/profile/me').length).toBeGreaterThan(readsBefore),
      LAZY_TIMEOUT,
    )

    const notice = await screen.findByTestId('profile-overview-delete-notice', {}, LAZY_TIMEOUT)
    expect(notice.textContent).toContain('已删除')
    expect(notice.textContent).toContain('30 天')
  }, CASE_TIMEOUT)
})

describe('修改主动完善（任务 2.4）', () => {
  it('编辑兴趣 / 职业 / 城市后提交 PUT /profile/me，请求体含三项且成功后重取', async () => {
    await renderOverview()
    const readsBefore = requestsTo('GET', '/profile/me').length

    fireEvent.change(screen.getByLabelText('兴趣'), {
      target: { value: '有机食材，本地菜' },
    })
    fireEvent.change(screen.getByLabelText('职业'), {
      target: { value: '餐饮经营者' },
    })
    fireEvent.change(screen.getByLabelText('城市'), {
      target: { value: '石家庄' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存主动完善' }))

    await waitFor(() => expect(requestsTo('PUT', '/profile/me')).toHaveLength(1), LAZY_TIMEOUT)

    // 请求体逐项对齐契约 ProfileUpdateRequest：兴趣按分隔符拆成数组
    const body = await requestsTo('PUT', '/profile/me')[0]?.body
    expect(body).toEqual({
      interests: ['有机食材', '本地菜'],
      occupation: '餐饮经营者',
      city: '石家庄',
    })

    // 成功后失效 profile.listMe → 重新取数（design.md D3：不做乐观更新）
    await waitFor(
      () => expect(requestsTo('GET', '/profile/me').length).toBeGreaterThan(readsBefore),
      LAZY_TIMEOUT,
    )
    expect(screen.getByTestId('profile-manual-success').textContent).toContain('主动完善已保存')
  }, CASE_TIMEOUT)
})

describe('画像接口失败：独立错误态与重试（任务 4.1，spec Scenario「接口失败显示错误态与重试」）', () => {
  it('画像接口失败：显示错误提示与重试，且不展示任何伪造的画像数据', async () => {
    setMockScenario('error')
    mountOverview()

    const boundary = await screen.findByTestId('profile-overview-data', {}, LAZY_TIMEOUT)
    await waitFor(() => expect(boundary.dataset.state).toBe('error'), LAZY_TIMEOUT)

    // 错误提示（文档未给逐字错误态文案，按父裁决取「加载失败」最小集合）+ 重试按钮
    expect(within(boundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(boundary).getByRole('button', { name: '重试' })).toBeTruthy()

    // 反向证据：失败时没有任何画像结论被渲染（标签 / 来源 / 开关 / 更新时间都不在 DOM）
    expect(within(overviewRegion()).queryByTestId('profile-overview')).toBeNull()
    expect(within(overviewRegion()).queryByTestId('profile-overview-tags')).toBeNull()
    expect(within(overviewRegion()).queryByTestId('profile-overview-sources')).toBeNull()
    expect(within(overviewRegion()).queryByTestId('profile-overview-updated-at')).toBeNull()
    expect(within(overviewRegion()).queryByText('画像标签')).toBeNull()
    expect(within(overviewRegion()).queryByText('年龄段')).toBeNull()
    expect(within(overviewRegion()).queryByRole('switch')).toBeNull()
  }, CASE_TIMEOUT)

  it('点重试后重新发请求并恢复：请求次数 +1，真实概览数据出现', async () => {
    setMockScenario('error')
    mountOverview()

    const boundary = await screen.findByTestId('profile-overview-data', {}, LAZY_TIMEOUT)
    await waitFor(() => expect(boundary.dataset.state).toBe('error'), LAZY_TIMEOUT)
    const readsBefore = requestsTo('GET', '/profile/me').length
    expect(readsBefore).toBe(1)

    // 服务端恢复后由用户点重试：查询客户端 retry: 0，页面不会自动重试
    setMockScenario(null)
    fireEvent.click(within(boundary).getByRole('button', { name: '重试' }))

    await screen.findByTestId('profile-overview', {}, LAZY_TIMEOUT)
    await waitFor(
      () => expect(requestsTo('GET', '/profile/me').length).toBe(readsBefore + 1),
      LAZY_TIMEOUT,
    )
    // 恢复后是接口返回的真实数据，不是本地兜底
    expect(screen.getByTestId('profile-overview-tags').textContent).toContain('年龄段')
    expect(screen.getByRole('switch', { name: '个性化推荐' })).toBeTruthy()
    expect(screen.queryByTestId('profile-overview-data')?.dataset.state).toBe('success')
  }, CASE_TIMEOUT)
})