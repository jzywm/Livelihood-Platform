/**
 * 数据源授权分区用例（openspec 变更 add-profile-management-page · 任务 3.1；
 * spec「数据源授权切换」的两个 Scenario、design.md D2 / D3 / D5）。
 *
 * 断言口径：
 * 1. 六类来源逐条渲染，枚举取值与中文名都来自契约（`ProfileSourceType`，openapi.yaml:427-431），
 *    切换控件**恰好三个**（履历 / 行为 / 评论），另外三类只有只读标识；
 * 2. 撤回行为授权：确实发出 `PUT /profile/auth`，请求体逐字段等于 `{source:'BEHAVIOR',authorized:false}`，
 *    随后开关读回关闭并给出「已停止采集」提示（spec Scenario「撤回行为授权后开关变为关闭」）；
 * 3. 重新开启同一项：请求体 `authorized:true`，状态以重取后的服务端数据切回（D3 不做乐观更新）；
 * 4. 实名项为**反向证据**：行内既无 `switch` 也无 `checkbox`，且给出「按注册协议」（spec Scenario
 *    「实名项不可切换」）；
 * 5. 购买 / 主动完善同样只读，并各自给出文档口径的依据；
 * 6. 六类枚举的取值集合与契约逐字相等，不自拟中文枚举键。
 *
 * 联调数据复用 `apps/pc/src/mocks/handlers`（任务 5.2）：不另编来源数据，写操作也真的改 mock 的
 * 授权状态，页面靠「失效重取」读回结果 —— 与生产链路同一条路径。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { profile as profileApi } from '@minsheng/api-client'
import { handlers } from '../../../mocks/handlers'
import { setMockScenario } from '../../../mocks/scenario'
import { createQueryClient } from '../../../query/client'
import { SourceSection, sourceRowTestId } from './SourceSection'

/** 冷启动与并行负载下首次渲染（含 antd 四态容器）慢于 findBy 默认 1s，给足窗口 */
const LAZY_TIMEOUT = { timeout: 8000 }

/**
 * 用例级预算：每条用例都要串行等首屏六行取数（react-query + MSW + antd），切换类用例还要
 * 再等「写请求落地 + 失效重取」两轮，等待窗口本身就是 8s，默认 5s 会先于等待窗口到期。
 * 取值口径 = 本机单跑实测 × 3 向上取整到 10s 的倍数，且不低于 30s；沿 `AuditSection.test.tsx`
 * 的 CASE_TIMEOUT 先例。
 */
const CASE_TIMEOUT = 30_000

/**
 * 六类来源的契约事实（`ProfileSourceType`，openapi.yaml:427-431）：
 * 枚举顺序 + 该枚举 description 给出的中文口径，逐字对应，不在用例里另造中文键。
 */
const CONTRACT_SOURCES = [
  { source: 'REALNAME', label: '实名', switchable: false },
  { source: 'RESUME', label: '履历', switchable: true },
  { source: 'BEHAVIOR', label: '行为', switchable: true },
  { source: 'REVIEW', label: '评论', switchable: true },
  { source: 'PURCHASE', label: '购买', switchable: false },
  { source: 'MANUAL', label: '主动完善', switchable: false },
] as const

/** 只读来源的依据文案（文档口径见分区实现的文件头说明） */
const EXPECTED_BASIS = {
  REALNAME: '按注册协议',
  PURCHASE: '按交易协议',
  MANUAL: '自愿、可随时修改',
} as const

const server = setupServer(...handlers)

interface AuthCapture {
  readonly method: string
  readonly path: string
  readonly body: unknown
}

/** 本文件捕获的授权写请求（只收 `PUT /profile/auth`，且只在开测后开始收） */
const authCaptures: AuthCapture[] = []

/** 用例装载期间为 true：`beforeEach` 复位授权态时产生的请求不计入断言 */
let capturing = false

const recordAuthRequest = ({ request }: { request: Request }): void => {
  if (!capturing) return
  if (request.method !== 'PUT') return
  const { pathname } = new URL(request.url)
  if (!pathname.endsWith('/profile/auth')) return
  const body = request.clone().json() as Promise<unknown>
  void body.then((parsed) => {
    authCaptures.push({ method: request.method, path: pathname, body: parsed })
  })
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
  server.events.on('request:start', recordAuthRequest)
})

afterAll(() => {
  server.events.removeListener('request:start', recordAuthRequest)
  server.close()
})

/**
 * 复位授权态：mock 的六类授权是模块级状态，会被上一条用例改动。
 * 复位走契约端点 `PUT /profile/auth`（不是另编数据），初始值与任务说明里 G2 的初始态一致：
 * RESUME / BEHAVIOR 已授权、REVIEW 未授权（实名 / 购买 / 主动完善只读，无需复位）。
 */
beforeEach(async () => {
  capturing = false
  authCaptures.length = 0
  await Promise.all([
    profileApi.updateAuth({ source: 'RESUME', authorized: true }),
    profileApi.updateAuth({ source: 'BEHAVIOR', authorized: true }),
    profileApi.updateAuth({ source: 'REVIEW', authorized: false }),
  ])
  authCaptures.length = 0
  capturing = true
})

afterEach(() => {
  capturing = false
  cleanup()
  // 场景值存在 localStorage：不复位会跨用例泄漏成 error / slow
  setMockScenario(null)
})

/** 挂载分区：查询客户端独立实例，失败不自动重试（错误态用例不被重试拖慢） */
function renderSection(): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <SourceSection />
    </QueryClientProvider>,
  )
}

/** 等首屏六类来源全部到位，返回行为行的开关（避免每条用例各写一遍等待） */
async function findSwitch(source: (typeof CONTRACT_SOURCES)[number]['source']): Promise<HTMLElement> {
  const row = await screen.findByTestId(sourceRowTestId(source), {}, LAZY_TIMEOUT)
  return within(row).getByRole('switch')
}

describe('SourceSection · 数据源授权（任务 3.1）', () => {
  it('六类数据源全部渲染，且只有履历 / 行为 / 评论带切换控件', async () => {
    renderSection()
    await screen.findByTestId(sourceRowTestId('REALNAME'), {}, LAZY_TIMEOUT)

    // 六条来源一条不少：按契约枚举逐条取行，并断言中文名逐字一致
    for (const { source, label } of CONTRACT_SOURCES) {
      const row = screen.getByTestId(sourceRowTestId(source))
      expect(row.textContent).toContain(label)
    }
    expect(screen.getAllByTestId(/^source-row-/)).toHaveLength(CONTRACT_SOURCES.length)

    // 恰好三类带可切换控件，且只可能是履历 / 行为 / 评论
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(3)
    expect(switches.map((control) => control.getAttribute('aria-label'))).toEqual([
      '履历数据授权',
      '行为数据授权',
      '评论数据授权',
    ])

    // 另外三类：有只读标识、没有任何可切换控件
    for (const { source } of CONTRACT_SOURCES.filter((item) => !item.switchable)) {
      const row = screen.getByTestId(sourceRowTestId(source))
      expect(within(row).getByTestId(`source-readonly-${source}`).textContent).toBe('只读')
      expect(within(row).queryByRole('switch')).toBeNull()
      expect(within(row).queryByRole('checkbox')).toBeNull()
    }
  }, CASE_TIMEOUT)

  it('撤回行为授权：请求体为 {source:BEHAVIOR,authorized:false}，开关变为关闭并提示已停止采集', async () => {
    renderSection()
    const switchControl = await findSwitch('BEHAVIOR')
    expect(switchControl.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(switchControl)

    // 请求体逐字段断言：只提交契约声明的 source / authorized 两个字段
    await waitFor(() => {
      expect(authCaptures).toHaveLength(1)
    })
    expect(authCaptures[0].method).toBe('PUT')
    expect(authCaptures[0].path.endsWith('/profile/auth')).toBe(true)
    expect(authCaptures[0].body).toEqual({ source: 'BEHAVIOR', authorized: false })

    // 开关读回关闭（状态来自失效重取，不是本地乐观改）
    await waitFor(() => {
      const row = screen.getByTestId(sourceRowTestId('BEHAVIOR'))
      expect(within(row).getByRole('switch').getAttribute('aria-checked')).toBe('false')
    })
    const rowAfter = screen.getByTestId(sourceRowTestId('BEHAVIOR'))
    expect(within(rowAfter).getByTestId('source-status-BEHAVIOR').textContent).toBe('未授权')
    expect(within(rowAfter).getByRole('switch').textContent).toBe('已关闭')

    // 撤回成功的生效提示（spec：提示已停止采集）
    const hint = screen.getByTestId('source-stop-hint')
    expect(hint.getAttribute('role')).toBe('status')
    expect(hint.textContent).toContain('已停止采集')
    expect(hint.textContent).toContain('行为')
  }, CASE_TIMEOUT)

  it('重新开启同一可切换项：请求体 authorized:true，状态以重取结果切回已授权', async () => {
    renderSection()
    const switchControl = await findSwitch('BEHAVIOR')

    // 先撤回，让这一项确实处于未授权态
    fireEvent.click(switchControl)
    await waitFor(() => {
      expect(authCaptures).toHaveLength(1)
    })
    await waitFor(() => {
      const row = screen.getByTestId(sourceRowTestId('BEHAVIOR'))
      expect(within(row).getByRole('switch').getAttribute('aria-checked')).toBe('false')
    })

    // 再重新开启
    fireEvent.click(screen.getByTestId('source-switch-BEHAVIOR'))
    await waitFor(() => {
      expect(authCaptures).toHaveLength(2)
    })
    expect(authCaptures[1].body).toEqual({ source: 'BEHAVIOR', authorized: true })

    await waitFor(() => {
      const row = screen.getByTestId(sourceRowTestId('BEHAVIOR'))
      expect(within(row).getByRole('switch').getAttribute('aria-checked')).toBe('true')
    })
    const rowAfter = screen.getByTestId(sourceRowTestId('BEHAVIOR'))
    expect(within(rowAfter).getByTestId('source-status-BEHAVIOR').textContent).toBe('已授权')
    expect(within(rowAfter).getByRole('switch').textContent).toBe('已开启')
    // 重新开启不是撤回，上一条「已停止采集」提示不得残留
    expect(screen.queryByTestId('source-stop-hint')).toBeNull()
  }, CASE_TIMEOUT)

  it('实名项只读：显示「按注册协议」说明，且行内不存在 switch / checkbox', async () => {
    renderSection()
    const row = await screen.findByTestId(sourceRowTestId('REALNAME'), {}, LAZY_TIMEOUT)

    // 只显示授权状态（mock 初始 REALNAME 已授权）
    expect(within(row).getByTestId('source-status-REALNAME').textContent).toBe('已授权')
    // 说明依据（spec 逐字要求「按注册协议」）
    expect(within(row).getByTestId('source-basis-REALNAME').textContent).toContain('按注册协议')
    // 反向证据：该行内没有任何可切换控件
    expect(within(row).queryByRole('switch')).toBeNull()
    expect(within(row).queryByRole('checkbox')).toBeNull()
  }, CASE_TIMEOUT)

  it('购买与主动完善同样只读，并各自给出依据说明', async () => {
    renderSection()
    await screen.findByTestId(sourceRowTestId('PURCHASE'), {}, LAZY_TIMEOUT)

    for (const source of ['PURCHASE', 'MANUAL'] as const) {
      const row = screen.getByTestId(sourceRowTestId(source))
      expect(within(row).getByTestId(`source-basis-${source}`).textContent).toContain(
        EXPECTED_BASIS[source],
      )
      expect(within(row).queryByRole('switch')).toBeNull()
      expect(within(row).queryByRole('checkbox')).toBeNull()
    }

    // 只读项也照实呈现授权状态：mock 初始 PURCHASE 未授权、MANUAL 已授权
    expect(screen.getByTestId('source-status-PURCHASE').textContent).toBe('未授权')
    expect(screen.getByTestId('source-status-MANUAL').textContent).toBe('已授权')
  }, CASE_TIMEOUT)

  it('六类来源的枚举取值逐字来自契约，不自拟中文枚举键', async () => {
    renderSection()
    await screen.findByTestId(sourceRowTestId('REALNAME'), {}, LAZY_TIMEOUT)

    // DOM 顺序里的 data-source 必须与契约枚举集合完全相等（多一个 / 少一个 / 换成中文键都算失败）
    const domSources = screen
      .getAllByTestId(/^source-row-/)
      .map((row) => row.getAttribute('data-source'))
    expect(domSources).toEqual(CONTRACT_SOURCES.map((item) => item.source))
    expect(new Set(domSources)).toEqual(
      new Set(['REALNAME', 'RESUME', 'BEHAVIOR', 'REVIEW', 'PURCHASE', 'MANUAL']),
    )

    // 中文名只能是标签，不能顶替枚举做行标识
    for (const { source, label } of CONTRACT_SOURCES) {
      expect(sourceRowTestId(source)).toBe(`source-row-${source}`)
      expect(screen.queryByTestId(`source-row-${label}`)).toBeNull()
    }
  }, CASE_TIMEOUT)
})

describe('SourceSection · 画像接口失败（任务 4.1，spec Scenario「接口失败显示错误态与重试」）', () => {
  it('接口失败：错误提示 + 重试，且不渲染任何来源行或授权结论', async () => {
    setMockScenario('error')
    renderSection()

    const boundary = await screen.findByTestId('source-list', {}, LAZY_TIMEOUT)
    await waitFor(() => expect(boundary.dataset.state).toBe('error'), LAZY_TIMEOUT)

    // 错误提示（最小集合「加载失败」）+ 重试按钮
    expect(within(boundary).getByText(/加载失败/)).toBeTruthy()
    expect(within(boundary).getByRole('button', { name: '重试' })).toBeTruthy()

    // 反向证据：失败时六类来源一条都不渲染，也没有任何授权结论或切换控件
    const region = screen.getByRole('region', { name: '数据源授权' })
    expect(within(region).queryAllByTestId(/^source-row-/)).toHaveLength(0)
    expect(within(region).queryByRole('switch')).toBeNull()
    expect(within(region).queryByText('实名')).toBeNull()
    expect(within(region).queryByText('已授权')).toBeNull()
    expect(within(region).queryByTestId('source-stop-hint')).toBeNull()
  }, CASE_TIMEOUT)
})