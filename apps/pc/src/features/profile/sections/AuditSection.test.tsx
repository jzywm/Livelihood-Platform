/**
 * 操作审计分区的分页用例（openspec 变更 add-profile-management-page · 任务 3.4；
 * spec `platform-frontend-profile` Requirement「审计与来源可查」Scenario「审计分页可翻页」）。
 *
 * 数据来源：`apps/pc/src/mocks/handlers/profile.ts` 的 `GET /profile/audit`（任务 5.2
 * 「测试必须复用同一份 handler，不另编数据」）。本文件不构造任何审计记录，只按该 handler
 * 返回的 6 条记录断言——两页不重叠（第 2 页 `total` 仍是 6）、越界页返回空 list。
 *
 * 覆盖五条：
 * 1. 首屏三列（操作类型 / 时间 / 明细）逐条对齐响应具体值；
 * 2. 点「下一页」请求 `page=2`，第二页独有值出现、第一页独有值消失；
 * 3. 「翻页保持筛选条件」：契约无筛选参数，判据为每次请求 `pageSize` 恒定、只有 `page` 变化；
 * 4. 越界翻页 → 可解释的空态而非崩溃，且能回到第 1 页恢复记录；
 * 5. total / 页码显示与响应一致（共 6 条来自响应 `total`，不按当前页行数推算）。
 *
 * 超时口径沿 `routes/access.test.tsx` 的 LAZY_TIMEOUT 先例：全量并行跑测时首屏取数
 * （react-query + MSW + 表格）实测可能超过 findBy 默认的 1s 窗口，故统一放宽到 8s。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { handlers } from '../../../mocks/handlers'
import { setMockScenario } from '../../../mocks/scenario'
import { createQueryClient } from '../../../query'
import { AUDIT_PAGE_SIZE, AuditSection } from './AuditSection'

/** 首屏取数（react-query + MSW + 表格）在并行负载下的等待窗口 */
const LOAD_TIMEOUT = { timeout: 8000 }

/**
 * 用例级预算：一条翻页用例要串行等 2~3 次 `LOAD_TIMEOUT` 级等待（首屏 + 每次翻页各一轮），
 * 默认 5s 会在全量并行负载下先于等待窗口超时；沿 `routes/access.test.tsx` 用例级 25s 的先例。
 */
const CASE_TIMEOUT = 30_000

/**
 * 联调 server：只属于本文件，`beforeAll` 启动、`afterAll` 关闭，不进全局 setup，
 * 未命中的端点按 `bypass` 放行（不把本文件判死）。
 */
const server = setupServer(...handlers)

/** 本文件关心的请求：`GET /profile/audit` 的查询串，用于断言翻页参数（不重写 handler） */
const auditQueries: URLSearchParams[] = []

const recordAuditQuery = ({ request }: { request: Request }): void => {
  const url = new URL(request.url)
  if (url.pathname.endsWith('/profile/audit')) auditQueries.push(url.searchParams)
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
  server.events.on('request:match', recordAuditQuery)
})

afterAll(() => {
  server.events.removeListener('request:match', recordAuditQuery)
  server.close()
})

afterEach(() => {
  cleanup()
  // 场景值存在 localStorage：不复位会跨用例泄漏成 slow / error
  setMockScenario(null)
  auditQueries.length = 0
})

/** 渲染分区：查询层每次给独立客户端（`retry: 0`，避免失败被自动重试掩盖） */
function renderSection() {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <AuditSection />
    </QueryClientProvider>,
  )
}

/** 分区本体：可访问名称 = 分区标题（父裁决 R2） */
const section = (): HTMLElement => screen.getByRole('region', { name: '操作审计' })

/** 翻页行文案（页码 / 页大小 / 总数三者同源，都是服务端与查询层的返回值） */
const pageInfo = (): string => screen.getByTestId('profile-audit-page-info').textContent ?? ''

/** 逐条取三列的文本，顺序即表格行序 */
const actionTexts = (): (string | null)[] =>
  screen.getAllByTestId('audit-action').map((cell) => cell.textContent)

const timeTexts = (): (string | null)[] =>
  screen.getAllByTestId('audit-at').map((cell) => cell.textContent)

const detailTexts = (): (string | null)[] =>
  screen.getAllByTestId('audit-detail').map((cell) => cell.textContent)

/** 等翻页行落到指定文案（数据到达前翻页行不渲染，故这里同时等到「本页响应已到达」） */
const waitForPageInfo = (text: string): Promise<void> =>
  waitFor(() => expect(pageInfo()).toBe(text), LOAD_TIMEOUT)

describe('首屏：操作类型 / 时间 / 明细（任务 3.4）', () => {
  it('第一页三列逐条与响应一致，且按时间倒序', async () => {
    renderSection()
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')

    // 三列表头存在（列序即契约字段顺序：操作类型 / 时间 / 明细）
    expect(screen.getByText('操作类型')).toBeTruthy()
    expect(screen.getByText('操作时间')).toBeTruthy()
    expect(screen.getByText('操作明细')).toBeTruthy()

    // 操作类型：契约五枚举 → 中文，第 1 页逐行对应
    expect(actionTexts()).toEqual(['查看', '授权', '修改', '删除', '关闭个性化'])
    // 操作时间：UTC → 东八区到秒（formatDateTime 口径）
    expect(timeTexts()).toEqual([
      '2026-09-16 10:00:00',
      '2026-09-15 18:00:00',
      '2026-09-12 17:30:00',
      '2026-09-10 16:00:00',
      '2026-09-05 15:20:00',
    ])
    // 操作明细：逐行取契约 `detail`
    expect(detailTexts()).toEqual([
      '查看画像标签与数据来源',
      '授权行为数据（长期记忆）',
      '主动完善：兴趣/职业/城市',
      '清除习惯与影响因素',
      '关闭个性化（后经修改画像重新开启）',
    ])
  }, CASE_TIMEOUT)
})

describe('翻页（任务 3.4 · Scenario「审计分页可翻页」）', () => {
  it('点下一页请求 page=2：第二页独有值出现、第一页独有值消失', async () => {
    renderSection()
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')
    expect(detailTexts()).toContain('查看画像标签与数据来源')

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitForPageInfo('第 2 页 / 每页 5 条 / 共 6 条')

    // 取数真的按第 2 页发出，且页大小不变
    const lastQuery = auditQueries.at(-1)
    expect(lastQuery?.get('page')).toBe('2')
    expect(lastQuery?.get('pageSize')).toBe(String(AUDIT_PAGE_SIZE))

    // 第二页与第一页不重叠：独有值出现、第一页独有值消失
    expect(await screen.findByText('查看画像（首次）', undefined, LOAD_TIMEOUT)).toBeTruthy()
    expect(detailTexts()).toEqual(['查看画像（首次）'])
    expect(screen.queryByText('查看画像标签与数据来源')).toBeNull()
  }, CASE_TIMEOUT)

  it('翻页不丢条件：契约无筛选参数，每次请求只有 page 变化、pageSize 恒定', async () => {
    renderSection()
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitForPageInfo('第 2 页 / 每页 5 条 / 共 6 条')
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    // 第 3 页越界（服务端返回空 list），请求照发：用来确认页码递增不夹带其它参数
    await waitFor(() => expect(auditQueries).toHaveLength(3), LOAD_TIMEOUT)

    // 契约 `GET /profile/audit` 只有 page / pageSize（accountId 仅越权自检、响应不回显），
    // 故「保持筛选条件」的判据是「参数集合固定且 pageSize 不漂移」。
    expect(auditQueries.map((query) => query.get('page'))).toEqual(['1', '2', '3'])
    expect(auditQueries.map((query) => query.get('pageSize'))).toEqual([
      String(AUDIT_PAGE_SIZE),
      String(AUDIT_PAGE_SIZE),
      String(AUDIT_PAGE_SIZE),
    ])
    for (const query of auditQueries) {
      expect([...query.keys()].sort()).toEqual(['page', 'pageSize'])
    }
  }, CASE_TIMEOUT)

  it('越界翻页显示空态而非崩溃，且能回到第 1 页', async () => {
    renderSection()
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitForPageInfo('第 2 页 / 每页 5 条 / 共 6 条')
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))

    // 越界页落「空态」：不是错误态、没有抛错，也没有渲染任何记录
    await waitFor(
      () => expect(screen.getByTestId('profile-audit').dataset.state).toBe('empty'),
      LOAD_TIMEOUT,
    )
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('这一页没有更多审计记录')).toBeTruthy()
    expect(screen.queryAllByTestId('audit-detail')).toHaveLength(0)

    // 分区本体与翻页行仍在，页码如实反映越界页，total 仍是 6
    expect(section()).toBeTruthy()
    expect(screen.getByTestId('profile-audit-page-info').textContent).toBe(
      '第 3 页 / 每页 5 条 / 共 6 条',
    )

    // 空态给可行动作：回到第 1 页后记录恢复
    fireEvent.click(screen.getByRole('button', { name: '回到第 1 页' }))
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')
    expect(detailTexts()).toHaveLength(AUDIT_PAGE_SIZE)
  }, CASE_TIMEOUT)
})

describe('总数与页码（任务 3.4）', () => {
  it('页码与总数取响应：共 6 条（不是当前页 5 条），第二页总数不变', async () => {
    renderSection()
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')

    // 当页 5 行、响应 total = 6：文案取 total，不数行
    expect(actionTexts()).toHaveLength(5)
    expect(screen.getByRole('button', { name: '上一页' }).hasAttribute('disabled')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitForPageInfo('第 2 页 / 每页 5 条 / 共 6 条')

    // 第二页只剩 1 条，total 仍是 6（total 来自响应，不是本页条数）
    expect(actionTexts()).toHaveLength(1)
    expect(screen.getByRole('button', { name: '上一页' }).hasAttribute('disabled')).toBe(false)

    // 回翻第 1 页：页码与行数都回到第一页
    fireEvent.click(screen.getByRole('button', { name: '上一页' }))
    await waitForPageInfo('第 1 页 / 每页 5 条 / 共 6 条')
    expect(actionTexts()).toHaveLength(5)
  }, CASE_TIMEOUT)
})

describe('审计接口失败：独立错误态与重试（任务 4.1，spec Scenario「接口失败显示错误态与重试」）', () => {
  it('接口失败：错误提示 + 重试，且不渲染任何审计行或翻页结论', async () => {
    setMockScenario('error')
    renderSection()

    const boundary = await screen.findByTestId('profile-audit', {}, LOAD_TIMEOUT)
    await waitFor(() => expect(boundary.dataset.state).toBe('error'), LOAD_TIMEOUT)

    // 错误提示（「加载失败」）+ 重试按钮
    expect(screen.getByText(/加载失败/)).toBeTruthy()
    expect(within(boundary).getByRole('button', { name: '重试' })).toBeTruthy()

    // 反向证据：没有任何审计记录，也没有「共 N 条」这类翻页结论
    expect(screen.queryAllByTestId('audit-action')).toHaveLength(0)
    expect(screen.queryAllByTestId('audit-at')).toHaveLength(0)
    expect(screen.queryAllByTestId('audit-detail')).toHaveLength(0)
    expect(screen.queryByTestId('profile-audit-pager')).toBeNull()
    expect(screen.queryByTestId('profile-audit-page-info')).toBeNull()
    // 分区本体仍在：错误不影响分区存在，其它入口照常可达
    expect(section()).toBeTruthy()
  })
})
