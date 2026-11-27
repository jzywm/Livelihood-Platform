/**
 * 监管工作台页面用例 —— openspec 变更 `add-supervise-workbench-page` · 任务 2.1 ~ 2.4。
 *
 * 覆盖 spec 的六个 Scenario(逐条对应见下),并锁定四条裁决:
 * - Ruling G:卡片值位只渲染数字,不出现单位槽;
 * - Ruling H:卡名 / 口径说明 / 下钻 `href` 与 `metricModel.ts` 的 D3 口径逐字一致;
 * - Ruling I:页级无权限的返回入口取当前角色落地页(纯监管身份退回仓库既有的
 *   「返回首页」`CONSUMER_HOME_PATH`,避免绕回本页);
 * - Ruling J:四段状态彼此独立,只有「四路全无权限」成为整页结论;「四卡全 0」只加结论提示,
 *   四卡与下钻入口照常(design.md D7)。
 *
 * 取数用 `WorkbenchLoaders` 注入替身(与 `ManageDashboardPage.test.tsx` 同一惯例),
 * 不起 Service Worker、不发真实网络;每个用例独立 `createQueryClient({ retry: 0 })`,
 * 失败一次即进入错误态,不共享缓存与重试计数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { ROLE_HOME_ROUTE } from '@minsheng/shared'
import { Role } from '@minsheng/shared'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../query/client'
import { useSessionStore } from '../stores/sessionStore'
import { CONSUMER_HOME_PATH } from '../routes/paths'
import type { WorkbenchLoaders } from '../features/supervise/workbench/data'
import { SuperviseWorkbenchPage } from './SuperviseWorkbenchPage'

vi.setConfig({ testTimeout: 20_000 })

/** 四张卡的稳定键与前端结构标识(独立于实现硬编码,锁死断言口径) */
const CARD_KEYS = ['certExpiring', 'trustedSubjects', 'fundsPending', 'rankingEntries'] as const

/** 卡片根节点 testid:页面与卡片都按这个标识定位同一张卡 */
function cardTestId(key: (typeof CARD_KEYS)[number]): string {
  return `supervise-workbench-metric-${key}`
}

/** D3 全量渲染的期望值:标题 / 计数 / 口径说明 / 下钻 href 逐条来自 design.md D3 */
const EXPECTED_CARDS: ReadonlyArray<{
  readonly key: (typeof CARD_KEYS)[number]
  readonly name: string
  readonly count: string
  readonly description: string
  readonly href: string
}> = [
  {
    key: 'certExpiring',
    name: '证照临期',
    count: '2',
    description: '临期证照的档案数',
    href: '/supervise/archives?certStatus=EXPIRING',
  },
  {
    key: 'trustedSubjects',
    name: '受信主体',
    count: '9',
    description: '信用总览可聚合的主体数',
    href: '/supervise/credit',
  },
  {
    key: 'fundsPending',
    name: '资金待对账',
    count: '5',
    description: '待对账流水条数',
    href: '/supervise/funds?reconcileStatus=PENDING',
  },
  {
    key: 'rankingEntries',
    name: '榜单条目',
    count: '12',
    description: '红黑榜条目总数',
    href: '/supervise/rankings',
  },
]

/** 四路缺省成功:固定计数,便于逐卡断言 */
function makeLoaders(overrides: Partial<WorkbenchLoaders> = {}): WorkbenchLoaders {
  return {
    loadExpiringCertsCount: async () => 2,
    loadTrustedSubjectsCount: async () => 9,
    loadPendingReconcileCount: async () => 5,
    loadRankingEntriesCount: async () => 12,
    ...overrides,
  }
}

/** 永不返回的取数:用于「四路都在取数」的加载态 */
const pendingForever = (): Promise<never> => new Promise<never>(() => {})

/** 403 / 2002 的无权限拒绝:经查询层映射为 `forbidden` 态,不落进错误态 */
const forbidden = (): Promise<never> =>
  Promise.reject(new ApiError('无权限访问该资源', { kind: 'forbidden', code: 2002, status: 403 }))

/** 挂页面:MemoryRouter 为下钻 Link 提供路由上下文(不渲染真实落地页) */
function renderPage(loaders: WorkbenchLoaders): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/supervise']}>
        <SuperviseWorkbenchPage loaders={loaders} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 等本卡进入成功态并返回根节点,后续断言都锁在同一节点上 */
async function expectCardSuccess(key: (typeof CARD_KEYS)[number]): Promise<HTMLElement> {
  const card = await screen.findByTestId(cardTestId(key))
  await waitFor(() => expect(card.dataset.state).toBe('success'))
  return card
}

beforeEach(() => {
  // 纯监管身份:页级无权限的返回入口会走「落地页即本页」的例外分支(Ruling I)
  useSessionStore.getState().loginAsDemo('REGULATOR')
})

afterEach(() => {
  cleanup()
  useSessionStore.getState().logout()
  vi.restoreAllMocks()
})

describe('任务 2.1 / spec Scenario「监管身份进入监管工作台」', () => {
  it('四卡标题、计数、口径说明与下钻 href 全部在场,且值位不带单位(Ruling G)', async () => {
    renderPage(makeLoaders())

    for (const item of EXPECTED_CARDS) {
      const card = await expectCardSuccess(item.key)

      // 标题:卡名由 metricModel 提供,与 D3 表逐字一致
      expect(within(card).getByText(item.name)).toBeTruthy()
      // 计数:值位文本就是数字
      expect(within(card).getByText(item.count)).toBeTruthy()
      // 口径说明:来自 metricModel 的 description,渲染在 KpiCard 的 hint 槽位
      expect(within(card).getByText(item.description)).toBeTruthy()

      // Ruling G:值位只有数字,没有单位槽(不臆造「条 / 家 / 个」)
      const kpi = within(card).getByTestId(`${cardTestId(item.key)}-kpi`)
      expect(kpi.querySelector('[data-slot="value-text"]')?.textContent).toBe(item.count)
      expect(kpi.querySelector('[data-slot="unit"]')).toBeNull()

      // 下钻链接 href 逐条等于 D3 口径(与落地页初始筛选同一份参数)
      const link = within(card).getByRole('link', { name: new RegExp(item.name) })
      expect(link.getAttribute('href')).toBe(item.href)
    }
  })

  it('页面唯一 h1 为「监管工作台」', async () => {
    renderPage(makeLoaders())
    await expectCardSuccess('certExpiring')

    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0].textContent).toBe('监管工作台')
  })
})

describe('任务 2.2 / spec Scenario「单卡失败不影响其余卡」', () => {
  it('资金一路失败:其余三卡计数仍在,失败卡给原因与重试;点重试只重取该路', async () => {
    const expiringLoader = vi.fn(async () => 2)
    const trustedLoader = vi.fn(async () => 9)
    const rankingLoader = vi.fn(async () => 12)
    let fundsAttempts = 0
    const fundsLoader = vi.fn(async () => {
      fundsAttempts += 1
      if (fundsAttempts === 1) {
        throw new ApiError('资金服务暂时不可用', { kind: 'http', status: 503 })
      }
      return 5
    })

    renderPage({
      loadExpiringCertsCount: expiringLoader,
      loadTrustedSubjectsCount: trustedLoader,
      loadPendingReconcileCount: fundsLoader,
      loadRankingEntriesCount: rankingLoader,
    })

    const failedCard = await screen.findByTestId(cardTestId('fundsPending'))
    await waitFor(() => expect(failedCard.dataset.state).toBe('error'))
    // 失败原因取自请求层给出的 message;重试入口在场
    expect(within(failedCard).getByText(/资金服务暂时不可用/)).toBeTruthy()
    expect(within(failedCard).getByRole('button', { name: '重试' })).toBeTruthy()
    // 不是整页错误:其余三卡照常成功
    for (const [key, count] of [
      ['certExpiring', '2'],
      ['trustedSubjects', '9'],
      ['rankingEntries', '12'],
    ] as const) {
      const other = await expectCardSuccess(key)
      expect(within(other).getByText(count)).toBeTruthy()
    }
    expect(screen.queryByTestId('supervise-workbench-forbidden')).toBeNull()
    expect(screen.queryByTestId('supervise-workbench-empty')).toBeNull()

    expect(fundsLoader).toHaveBeenCalledTimes(1)

    // 点重试:只有资金那一路被再次调用,其余三路调用次数不变
    fireEvent.click(within(failedCard).getByRole('button', { name: '重试' }))
    await waitFor(() => expect(failedCard.dataset.state).toBe('success'))
    expect(within(failedCard).getByText('5')).toBeTruthy()
    expect(fundsLoader).toHaveBeenCalledTimes(2)
    expect(expiringLoader).toHaveBeenCalledTimes(1)
    expect(trustedLoader).toHaveBeenCalledTimes(1)
    expect(rankingLoader).toHaveBeenCalledTimes(1)
  })
})

describe('任务 2.3 / spec Scenario「全部无权限」与页级加载、空态', () => {
  it('四路均 403 / 2002:页级无权限结论 + 返回入口,不呈现四个空卡或「没有待办」', async () => {
    renderPage(
      makeLoaders({
        loadExpiringCertsCount: forbidden,
        loadTrustedSubjectsCount: forbidden,
        loadPendingReconcileCount: forbidden,
        loadRankingEntriesCount: forbidden,
      }),
    )

    const notice = await screen.findByTestId('supervise-workbench-forbidden')
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.textContent).toContain('无权限')

    // 纯监管身份的落地页就是本页,返回入口退回仓库既有的「返回首页」出口;
    // 文案随落点变化:落到 `/` 时写「返回首页」(Ruling I / design D7)
    const back = within(notice).getByRole('link', { name: '返回首页' })
    expect(back.getAttribute('href')).toBe(CONSUMER_HOME_PATH)

    // spec:MUST NOT 呈现为四个空卡或「没有待办」
    expect(screen.queryByTestId('supervise-workbench-metrics')).toBeNull()
    for (const key of CARD_KEYS) {
      expect(screen.queryByTestId(cardTestId(key))).toBeNull()
    }
    expect(screen.queryByTestId('supervise-workbench-empty')).toBeNull()
    // 无权限不给重试(重试不会改变授权)
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('返回入口取当前角色落地页:非监管角色取 ROLE_HOME_ROUTE[role]', async () => {
    useSessionStore.getState().loginAsDemo('MERCHANT')
    renderPage(
      makeLoaders({
        loadExpiringCertsCount: forbidden,
        loadTrustedSubjectsCount: forbidden,
        loadPendingReconcileCount: forbidden,
        loadRankingEntriesCount: forbidden,
      }),
    )

    const notice = await screen.findByTestId('supervise-workbench-forbidden')
    // 非监管角色的落点是其工作台落地页(/workspace),文案写「返回工作台」
    const back = within(notice).getByRole('link', { name: '返回工作台' })
    expect(back.getAttribute('href')).toBe(ROLE_HOME_ROUTE[Role.MERCHANT])
    expect(back.getAttribute('href')).toBe('/workspace')
  })

  it('四路都在取数:页面给加载说明,每张卡各自保持加载态', async () => {
    renderPage(
      makeLoaders({
        loadExpiringCertsCount: pendingForever,
        loadTrustedSubjectsCount: pendingForever,
        loadPendingReconcileCount: pendingForever,
        loadRankingEntriesCount: pendingForever,
      }),
    )

    const pageLoading = screen.getByTestId('supervise-workbench-loading')
    expect(pageLoading.getAttribute('role')).toBe('status')
    expect(pageLoading.textContent).toContain('正在加载')

    for (const key of CARD_KEYS) {
      const card = screen.getByTestId(cardTestId(key))
      expect(card.dataset.state).toBe('loading')
      expect(card.getAttribute('aria-busy')).toBe('true')
      expect(within(card).getByText('正在取数…')).toBeTruthy()
    }
    // 加载中不得冒充「无权限」或「没有待办」
    expect(screen.queryByTestId('supervise-workbench-forbidden')).toBeNull()
    expect(screen.queryByTestId('supervise-workbench-empty')).toBeNull()
  })

  it('四卡计数全为 0:结论条与四卡同时在场,0 仍可下钻(design D7)', async () => {
    renderPage(
      makeLoaders({
        loadExpiringCertsCount: async () => 0,
        loadTrustedSubjectsCount: async () => 0,
        loadPendingReconcileCount: async () => 0,
        loadRankingEntriesCount: async () => 0,
      }),
    )

    const empty = await screen.findByTestId('supervise-workbench-empty')
    expect(empty.getAttribute('role')).toBe('status')
    expect(empty.textContent).toContain('没有待处理事项')
    expect(screen.queryByTestId('supervise-workbench-forbidden')).toBeNull()

    // 结论由提示条承担,入口由四卡承担:四卡仍在、计数位是 0、口径说明与 href 保留
    expect(screen.getByTestId('supervise-workbench-metrics')).toBeTruthy()
    for (const item of EXPECTED_CARDS) {
      const card = await expectCardSuccess(item.key)
      expect(within(card).getByText('0')).toBeTruthy()
      expect(within(card).getByText(item.description)).toBeTruthy()
      const link = within(card).getByRole('link', { name: new RegExp(item.name) })
      expect(link.getAttribute('href')).toBe(item.href)
    }
  })

  it('单卡为 0、其余非 0:该卡 success 显示 0,不触发空态提示条(0 不被当 falsy)', async () => {
    renderPage(makeLoaders({ loadExpiringCertsCount: async () => 0 }))

    const zeroCard = await expectCardSuccess('certExpiring')
    expect(within(zeroCard).getByText('0')).toBeTruthy()
    const zeroLink = within(zeroCard).getByRole('link', { name: /证照临期/ })
    expect(zeroLink.getAttribute('href')).toBe('/supervise/archives?certStatus=EXPIRING')

    for (const [key, count] of [
      ['trustedSubjects', '9'],
      ['fundsPending', '5'],
      ['rankingEntries', '12'],
    ] as const) {
      const card = await expectCardSuccess(key)
      expect(within(card).getByText(count)).toBeTruthy()
    }
    // 0 只是本卡的计数,不是「全都没有待办」:结论条不得出现
    expect(screen.queryByTestId('supervise-workbench-empty')).toBeNull()
  })
})

describe('Ruling J:四段状态彼此独立,不聚合成整页 loading / error', () => {
  it('单卡 pending 只让该卡显示加载,其余三卡成功且页面不出现加载说明', async () => {
    renderPage(
      makeLoaders({
        loadTrustedSubjectsCount: pendingForever,
      }),
    )

    const pendingCard = screen.getByTestId(cardTestId('trustedSubjects'))
    expect(pendingCard.dataset.state).toBe('loading')
    for (const key of ['certExpiring', 'fundsPending', 'rankingEntries'] as const) {
      await expectCardSuccess(key)
    }
    // 三路已成功,四路不再全 loading → 页级加载说明消失,卡区照常
    await waitFor(() => expect(screen.queryByTestId('supervise-workbench-loading')).toBeNull())
    expect(pendingCard.dataset.state).toBe('loading')
    expect(screen.queryByTestId('supervise-workbench-forbidden')).toBeNull()
    expect(screen.queryByTestId('supervise-workbench-empty')).toBeNull()
  })

  it('单卡无权限只降级该卡,不触发页级无权限结论,也不给重试', async () => {
    renderPage(makeLoaders({ loadRankingEntriesCount: forbidden }))

    const forbiddenCard = await screen.findByTestId(cardTestId('rankingEntries'))
    await waitFor(() => expect(forbiddenCard.dataset.state).toBe('forbidden'))
    expect(within(forbiddenCard).getByText(/无权限/)).toBeTruthy()
    expect(within(forbiddenCard).queryByRole('button', { name: '重试' })).toBeNull()

    for (const key of ['certExpiring', 'trustedSubjects', 'fundsPending'] as const) {
      await expectCardSuccess(key)
    }
    expect(screen.queryByTestId('supervise-workbench-forbidden')).toBeNull()
  })
})

describe('任务 2.4 / spec Scenario「页面不含写操作」', () => {
  it('D3 全量渲染下:无处置 / 下发核查单 / 调整榜单按钮,也无预警列表区域', async () => {
    renderPage(makeLoaders())
    // 四卡全部成功,确属 D3 全量渲染,而不是空态 / 无权限态
    for (const item of EXPECTED_CARDS) {
      await expectCardSuccess(item.key)
    }

    // 按可访问名称断言:三类写操作按钮都不存在
    for (const name of ['处置', '下发核查单', '调整榜单']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    // 只读页在成功态下不应有任何按钮(重试只出现在降级卡上)
    expect(screen.queryAllByRole('button')).toHaveLength(0)

    // 按 testid 与区域名双向断言:不存在预警列表区域
    for (const testId of [
      'supervise-warning-list',
      'supervise-workbench-warning-list',
      'warning-list',
    ]) {
      expect(screen.queryByTestId(testId)).toBeNull()
    }
    expect(screen.queryByRole('region', { name: /预警/ })).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/预警/)).toBeNull()
  })
})