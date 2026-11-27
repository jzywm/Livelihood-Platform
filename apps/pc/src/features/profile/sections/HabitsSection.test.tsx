/**
 * 我的习惯分区用例（openspec 变更 add-profile-management-page · 任务 3.2 / 3.3；
 * spec「习惯与影响因素的可读呈现」两个 Scenario + MUST NOT 人格推断标签）。
 *
 * 口径：
 * - 数据一律经**既有 MSW handler**（`mocks/handlers/profile.ts`，任务 5.2「测试复用同一份 handler，
 *   不另写页面内假数据」），本文件不构造任何画像结论；`empty` / `error` 两态用 `mocks/scenario.ts`
 *   的既有场景开关触发，不新增 mock 分支；
 * - 断言用**契约里的具体值**（样本量 37 / 置信度 85% / 证据原文），而不是「存在某个按钮」这类
 *   弱断言；空态同时做反向断言（不出现任何百分比、不出现权重字样、不出现任何一行习惯）；
 * - 人格推断禁令按 spec MUST NOT 做反向断言，且展开前后都查，避免证据文本里混入推断结论；
 * - 清除习惯用 MSW 生命周期事件计数请求：确认前 DELETE 必须为 0，确认后必须恰好 1 次且随后重取
 *   （design D3：失效重取，不做乐观更新）。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { handlers } from '../../../mocks/handlers'
import { setMockScenario } from '../../../mocks/scenario'
import { createQueryClient } from '../../../query/client'
import { HABITS_SECTION_ID, HabitsSection } from './HabitsSection'

/**
 * 契约枚举（唯一事实源：`services/profile/docs/openapi.yaml:630-639`）。
 * 逐字抄进用例是有意的：页面若漏渲染某一类，这里立刻红，而不是「渲染了返回的那几条」也算过。
 */
const CONTRACT_HABIT_TYPES = [
  'CATEGORY_PREF',
  'PRICE_BAND',
  'TIME_WINDOW',
  'FREQUENCY',
  'SUPPLIER_TRUST',
  'CHANNEL',
] as const

const CONTRACT_FACTOR_CODES = [
  'PRICE',
  'CREDIT',
  'TRACE',
  'REVIEW',
  'DELIVERY',
  'BRAND',
  'PROMO',
  'SPEC',
  'FRESHNESS',
  'CERT',
] as const

/** 六类习惯的中文名（openapi.yaml:630-634 描述 + 需求文档 §3） */
const HABIT_TYPE_LABELS: Record<(typeof CONTRACT_HABIT_TYPES)[number], string> = {
  CATEGORY_PREF: '品类偏好',
  PRICE_BAND: '价格带',
  TIME_WINDOW: '时段',
  FREQUENCY: '频次',
  SUPPLIER_TRUST: '供应商信任',
  CHANNEL: '渠道',
}

/** 十类因素的中文名（openapi.yaml:635-639 + 需求文档 §3「购买影响因素权重」十类） */
const FACTOR_CODE_LABELS: Record<(typeof CONTRACT_FACTOR_CODES)[number], string> = {
  PRICE: '价格',
  CREDIT: '信用',
  TRACE: '溯源',
  REVIEW: '评价',
  DELIVERY: '时效',
  BRAND: '品牌',
  PROMO: '优惠',
  SPEC: '规格',
  FRESHNESS: '新鲜度',
  CERT: '资质齐全',
}

/** 空态说明：逐字取 spec Scenario「无习惯数据展示空态」 */
const EMPTY_TEXT = '样本不足或尚未开启个性化'

/** 人格推断标签禁令（spec MUST NOT）的检索口径 */
const PERSONALITY_PATTERN = /MBTI|性格|人格|心理画像/

/**
 * 懒加载分区首次解析的等待上限（只放大窗口，不改任何断言强度）。
 * 实测依据：本机 79 文件全量并行 + 覆盖率插桩下，默认 5000ms 用例超时与 8s 等待窗口都会超窗，
 * 该分区仍停在 `data-state="loading"`（全量跑测只剩本条失败，单跑毫秒级）；30s 覆盖本机最慢场景。
 * 用例级超时统一 60_000，必须大于该等待窗口，否则默认 5000ms 会先于 30s 窗口把用例判超时。
 */
const LAZY_TIMEOUT = { timeout: 30_000 }

interface RecordedRequest {
  readonly method: string
  readonly pathname: string
}

const requests: RecordedRequest[] = []

/** 请求路径归一：事件里的 url 可能是绝对地址（axios 在 jsdom 下按 origin 解析），只比较 pathname */
const pathnameOf = (url: string): string => new URL(url, 'http://localhost').pathname

const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
  server.events.on('request:start', ({ request }) => {
    requests.push({ method: request.method, pathname: pathnameOf(request.url) })
  })
})

beforeEach(() => {
  requests.length = 0
})

afterEach(() => {
  cleanup()
  // 场景是运行期开关：每条用例后复位 success，避免泄漏给下一条
  setMockScenario(null)
})

afterAll(() => {
  server.close()
})

/** 独立查询客户端（关闭重试），避免用例间共享缓存与重试计数 */
const renderSection = () =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <HabitsSection />
    </QueryClientProvider>,
  )

const region = (): HTMLElement => screen.getByTestId(HABITS_SECTION_ID)

const body = (): HTMLElement => screen.getByTestId(`${HABITS_SECTION_ID}-body`)

/** 习惯行：以契约字段 `data-habit-type` 定位，不依赖顺序 */
const habitRows = (): HTMLElement[] => [
  ...region().querySelectorAll<HTMLElement>('[data-habit-type]'),
]

/** 因素行：以契约字段 `data-factor-code` 定位 */
const factorRows = (): HTMLElement[] => [
  ...region().querySelectorAll<HTMLElement>('[data-factor-code]'),
]

/** 等成功态（习惯列表渲染出来） */
const waitForHabits = () =>
  screen.findByTestId(`${HABITS_SECTION_ID}-habits`, undefined, LAZY_TIMEOUT)

/** 本分区读接口的请求次数：用于断言「点重试后确实重新发了一次请求」 */
const habitReadCount = (): number =>
  requests.filter((request) => request.method === 'GET' && request.pathname === '/profile/me/habits')
    .length

const rowByHabitType = (habitType: string): HTMLElement => {
  const row = habitRows().find((candidate) => candidate.dataset.habitType === habitType)
  if (row === undefined) throw new Error(`未渲染习惯类型 ${habitType}`)
  return row
}

const rowByFactorCode = (factorCode: string): HTMLElement => {
  const row = factorRows().find((candidate) => candidate.dataset.factorCode === factorCode)
  if (row === undefined) throw new Error(`未渲染因素码 ${factorCode}`)
  return row
}

describe('我的习惯 · 六类习惯 + 十类因素（任务 3.2）', () => {
  it('渲染契约全集：六类习惯与十类购买影响因素逐条在场，且每类都有可读名与权重', async () => {
    renderSection()
    await waitForHabits()

    // 数量与契约枚举一致（六类 / 十类），不是「渲染了接口返回的几条」
    expect(habitRows()).toHaveLength(CONTRACT_HABIT_TYPES.length)
    expect(factorRows()).toHaveLength(CONTRACT_FACTOR_CODES.length)

    // 逐条断言枚举值：集合相等即「六类 / 十类全部在场」，顺序不参与断言（页面按响应顺序渲染）
    const renderedHabitTypes = habitRows().map((row) => row.dataset.habitType ?? '')
    const renderedFactorCodes = factorRows().map((row) => row.dataset.factorCode ?? '')
    expect([...renderedHabitTypes].sort()).toEqual([...CONTRACT_HABIT_TYPES].sort())
    expect([...renderedFactorCodes].sort()).toEqual([...CONTRACT_FACTOR_CODES].sort())

    // 逐条断言可读名：类型 → 中文名，一个不漏
    for (const habitType of CONTRACT_HABIT_TYPES) {
      expect(
        within(rowByHabitType(habitType)).getByText(HABIT_TYPE_LABELS[habitType]),
      ).toBeTruthy()
    }
    for (const factorCode of CONTRACT_FACTOR_CODES) {
      expect(within(rowByFactorCode(factorCode)).getByText(FACTOR_CODE_LABELS[factorCode])).toBeTruthy()
    }

    // 每条都给出权重（spec「展示六类习惯与十类购买影响因素权重」）：16 条 = 6 + 10
    expect(region().textContent?.match(/权重 \d+%/g)).toHaveLength(
      CONTRACT_HABIT_TYPES.length + CONTRACT_FACTOR_CODES.length,
    )

    // 两组各自成组，且不把「权重」说成人格推断（spec MUST NOT）
    expect(within(region()).getByText('习惯结论')).toBeTruthy()
    expect(within(region()).getByText('购买影响因素权重')).toBeTruthy()
    expect(region().textContent ?? '').not.toMatch(PERSONALITY_PATTERN)
  }, 60_000)

  it('展开某条：样本量、置信度、结构化证据三项具体值都出现；收起后明细消失', async () => {
    renderSection()
    await waitForHabits()

    // 展开「品类偏好」：契约与 mock 的具体值 37 / 0.85 / 证据原文
    const habitRow = rowByHabitType('CATEGORY_PREF')
    const habitButton = within(habitRow).getByRole('button')
    expect(habitButton.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('样本量 37')).toBeNull()

    fireEvent.click(habitButton)
    expect(habitButton.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('样本量 37')).toBeTruthy()
    expect(screen.getByText('置信度 85%')).toBeTruthy()
    expect(screen.getByText('近 90 天内 11 次在同类中选择了溯源链完整的选项')).toBeTruthy()

    // 展开因素「价格」：具体值 17 / 0.80 / 证据原文；同一时刻只展开一条（习惯明细收起）
    const factorRow = rowByFactorCode('PRICE')
    fireEvent.click(within(factorRow).getByRole('button'))
    expect(screen.getByText('样本量 17')).toBeTruthy()
    expect(screen.getByText('置信度 80%')).toBeTruthy()
    expect(screen.getByText('17 次采购中 11 次在同类中选择单价较低且溯源完整的选项')).toBeTruthy()
    expect(screen.queryByText('样本量 37')).toBeNull()

    // 再点一次收起：明细从可访问树里移除，行仍在
    fireEvent.click(within(factorRow).getByRole('button'))
    expect(within(factorRow).getByRole('button').getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('样本量 17')).toBeNull()
    expect(factorRows()).toHaveLength(CONTRACT_FACTOR_CODES.length)
  }, 60_000)

  it('不展示人格推断标签：成功态与展开态都不出现 MBTI / 性格 / 人格 / 心理画像', async () => {
    renderSection()
    await waitForHabits()

    // 反向断言 1：整区文本里没有任何人格推断词
    expect(region().textContent ?? '').not.toMatch(PERSONALITY_PATTERN)
    expect(screen.queryByText(PERSONALITY_PATTERN)).toBeNull()

    // 反向断言 2：展开证据后仍不得出现（证据只描述行为与标的）
    fireEvent.click(within(rowByHabitType('CATEGORY_PREF')).getByRole('button'))
    fireEvent.click(within(rowByFactorCode('PRICE')).getByRole('button'))
    expect(region().textContent ?? '').not.toMatch(PERSONALITY_PATTERN)
    expect(screen.queryByText(PERSONALITY_PATTERN)).toBeNull()
  }, 60_000)
})

describe('我的习惯 · 空态与失败态分开（任务 3.2，spec「无习惯数据展示空态」）', () => {
  it('请求成功但无数据：显示「样本不足或尚未开启个性化」，不出现任何权重与占位数字', async () => {
    // 既有 empty 场景：handler 的集合装配返回空数组，请求本身仍是 200，不等于失败
    setMockScenario('empty')
    renderSection()

    expect(await screen.findByText(EMPTY_TEXT, undefined, LAZY_TIMEOUT)).toBeTruthy()
    expect(body().dataset.state).toBe('empty')

    // 反向断言：没有百分比、没有「权重」字样、没有任何一行习惯或因素
    expect(screen.queryByText(/%/)).toBeNull()
    expect(region().textContent ?? '').not.toMatch(/\d+%/)
    expect(region().textContent ?? '').not.toContain('权重')
    expect(habitRows()).toHaveLength(0)
    expect(factorRows()).toHaveLength(0)
    // 空态没有可清除的对象，不给清除入口（避免「清除空气」的误导）
    expect(screen.queryByRole('button', { name: '清除习惯' })).toBeNull()
  }, 60_000)

  it('请求失败：呈现「暂时无法获取」与重试，也不出现空态说明（任务 4.1 / 4.2）', async () => {
    setMockScenario('error')
    renderSection()

    await waitFor(() => expect(body().dataset.state).toBe('error'), LAZY_TIMEOUT)
    const alert = await screen.findByRole('alert', undefined, LAZY_TIMEOUT)

    // 4.2 降级文案逐字取 tasks 原文（父裁决 R12），不是空态的另一种说法
    expect(within(alert).getByTestId(`${HABITS_SECTION_ID}-error-title`).textContent).toBe(
      '暂时无法获取',
    )
    // 服务端给出的失败原因原样呈现（mock 的 error 场景文案），不自拟
    expect(screen.getByText(/模拟服务端内部错误/)).toBeTruthy()

    // 4.1：错误态必须有重试按钮
    expect(within(alert).getByRole('button', { name: '重试' })).toBeTruthy()

    // 关键区分（反向证据）：失败 MUST NOT 显示成空态，空态说明不在 DOM
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull()
    expect(screen.queryByTestId(`${HABITS_SECTION_ID}-empty`)).toBeNull()
    expect(body().dataset.state).not.toBe('empty')

    // 反向断言：失败时没有任何伪造的习惯 / 因素数据
    expect(habitRows()).toHaveLength(0)
    expect(factorRows()).toHaveLength(0)
    expect(region().textContent ?? '').not.toMatch(/\d+%/)
    expect(region().textContent ?? '').not.toContain('权重')
  }, 60_000)

  it('点重试后重新发请求并恢复：请求次数 +1，真实习惯数据出现（任务 4.1）', async () => {
    setMockScenario('error')
    renderSection()

    await waitFor(() => expect(body().dataset.state).toBe('error'), LAZY_TIMEOUT)
    const readsBefore = habitReadCount()
    expect(readsBefore).toBe(1)

    // 服务端恢复后由用户点重试：查询客户端 retry: 0，页面不会自动重试，因此这次请求归重试按钮
    setMockScenario(null)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitForHabits()
    expect(habitReadCount()).toBe(readsBefore + 1)
    // 恢复后是真实数据（契约六类），不是空态、也不是占位
    expect(habitRows()).toHaveLength(CONTRACT_HABIT_TYPES.length)
    expect(factorRows()).toHaveLength(CONTRACT_FACTOR_CODES.length)
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull()
    expect(screen.queryByTestId(`${HABITS_SECTION_ID}-error`)).toBeNull()
  }, 60_000)
})

describe('我的习惯 · 清除习惯（任务 3.3）', () => {
  /** 契约路径上的请求计数：DELETE /profile/me/habits 与它的重取 GET */
  const deleteCount = (): number =>
    requests.filter((request) => request.method === 'DELETE' && request.pathname === '/profile/me/habits')
      .length
  const getCount = (): number =>
    requests.filter((request) => request.method === 'GET' && request.pathname === '/profile/me/habits')
      .length

  it('二次确认后调用 DELETE /profile/me/habits 并重取，随后提示已清除；确认前不发请求', async () => {
    renderSection()
    await waitForHabits()

    // 初始读：恰好一次 GET
    expect(getCount()).toBe(1)

    // 点清除 → 只开二次确认，不发任何 DELETE
    fireEvent.click(screen.getByRole('button', { name: '清除习惯' }))
    expect(await screen.findByText(/30 天内清理/, undefined, LAZY_TIMEOUT)).toBeTruthy()
    expect(deleteCount()).toBe(0)
    expect(getCount()).toBe(1)

    // 确认 → 一次 DELETE，随后按同一查询键失效重取（GET 次数 +1）
    fireEvent.click(screen.getByRole('button', { name: /确认执行/ }))
    expect(await screen.findByText('已清除', undefined, LAZY_TIMEOUT)).toBeTruthy()
    await waitFor(() => expect(deleteCount()).toBe(1), LAZY_TIMEOUT)
    await waitFor(() => expect(getCount()).toBe(2), LAZY_TIMEOUT)

    // 重取的是同一份 handler 数据：页面不因「删了」自造空态（契约未规定删除后的读返回）
    expect(screen.queryByText(EMPTY_TEXT)).toBeNull()
    expect(habitRows()).toHaveLength(CONTRACT_HABIT_TYPES.length)
    // antd Modal 首次挂载 + 并行跑测的转换开销会超过 vitest 缺省 5s；与上文体例一致取 60_000，
    // 且必须大于 LAZY_TIMEOUT 的 30s 窗口，否则用例级先到期、等待窗口形同虚设。
  }, 60_000)

  it('取消二次确认：不发 DELETE，也不出现「已清除」', async () => {
    renderSection()
    await waitForHabits()

    fireEvent.click(screen.getByRole('button', { name: '清除习惯' }))
    expect(await screen.findByText(/30 天内清理/, undefined, LAZY_TIMEOUT)).toBeTruthy()

    // antd 两字按钮会插入空格，取消按钮按正则匹配（先例 DangerConfirm.test.tsx:9）
    fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }))

    // 关闭判据用可访问树：antd Modal 关闭后只隐藏、不卸载节点，故不拿 textContent 判断
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), LAZY_TIMEOUT)
    expect(deleteCount()).toBe(0)
    expect(screen.queryByText('已清除')).toBeNull()
    expect(getCount()).toBe(1)
  }, 60_000)
})