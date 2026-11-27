/**
 * R-02「全量档案核验」页面用例 —— openspec 变更 add-supervise-pages · 任务 1.1 / 1.2 / 1.3。
 *
 * 覆盖口径与 spec 的两个 Scenario 一一对应:
 * - 任务 1.2 / Scenario「临期证照可辨识」:EXPIRING 行渲染「临期」语义徽章(warning 档)并附
 *   逐条渲染的异常标签;EXPIRED 行渲染「已过期」(error 档);VALID / UNDER_REVIEW 也有明确呈现;
 *   `anomalyTags` 为空时不渲染空标签容器。
 * - 任务 1.1 / Scenario「筛选组合生效」:行点击翻到第 2 页后,分别改行业、证照状态、关键词,
 *   三条件同时出现在同一次请求里,且请求页码与受控分页的激活项都回到第 1 页。
 * - 任务 1.3:行点击打开抽屉,抽屉内含证照 / 处罚 / 抽检三个分区(数据取自既有端点 CRED-4);
 *   档案取不到时三分区原位空态,不编造静态档案。
 * - 任务 3.2(变更 add-supervise-workbench-page,design.md D4):首次渲染读 `?certStatus=`,
 *   合法枚举作为证照状态初值并进入首次请求;非法值按未筛选处理;页面内改动筛选写回地址栏。
 *   三条用例见 `任务 3.2 · 地址栏参数 → 初始筛选`。
 *
 * 取数链路不 mock 页面模块:测试经 `@minsheng/api-client` 的 `setTransportAdapter` 注入内存传输,
 * 页面 → 查询层 → 端点函数 → request() 全部走真实实现,且**不触网**(适配器在内存里直接给信封),
 * 因此「筛选参数下发」与「页码归 1」是本页真实行为,而不是替身造出来的。路由注册归 G6,
 * 故只用 MemoryRouter 包一层。
 *
 * 等待预算说明(只放宽预算,不放宽断言):本机 fan-out 期间多条 vitest 并行、jsdom 下 antd
 * Table / Drawer 首帧明显慢于隔离运行,仓库既有页面用例(ShopsPage / DemoDataRegion)同样
 * 显式放宽了等待预算与用例级预算;这里统一取 `WAIT_TIMEOUT`(15s)与 `IT_TIMEOUT`(30s)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { setTransportAdapter } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { createQueryClient } from '../query/client'
import type { CreateQueryClientOptions } from '../query/client'
import {
  SUPERVISE_ARCHIVES_PAGE_SIZE,
  type MerchantArchive,
  type MerchantAuditItem,
} from '../features/supervise/archives'
import { SuperviseArchivesPage } from './SuperviseArchivesPage'

vi.setConfig({ testTimeout: 20_000 })

type AuditPage = cred.components['schemas']['MerchantAuditPage']
type MerchantDetail = cred.components['schemas']['MerchantDetail']

/** 查询与渲染的等待预算(仅放宽预算,断言不变;对齐 ShopsPage / DemoDataRegion 的既有写法) */
const WAIT_TIMEOUT = 15_000
/** 用例级预算:筛选用例会连续触发 4 次取数并等待 3 次渲染 */
const IT_TIMEOUT = 30_000
/** 单元素查找预算:抽屉内容要等一次 detail 取数 + Drawer 首帧 */
const FIND_OPTIONS = { timeout: WAIT_TIMEOUT } as const

/** 契约条目工厂:字段逐字对齐 `MerchantAuditItem` */
function makeAuditItem(overrides: Partial<MerchantAuditItem> = {}): MerchantAuditItem {
  return {
    merchantId: 'mer_1',
    name: '张*饭馆',
    industry: '餐饮',
    certStatus: 'EXPIRING',
    creditScore: 65,
    updatedAt: '2026-01-15T02:00:00Z',
    ...overrides,
  }
}

/**
 * 列表样本:四种证照状态各一条,临期 / 过期行带异常标签,VALID 行不带
 * (`anomalyTags` 缺省即「无异常」)。
 */
const AUDIT_ITEMS: readonly MerchantAuditItem[] = [
  makeAuditItem({
    merchantId: 'm_expiring',
    name: '张*饭馆',
    industry: '餐饮',
    certStatus: 'EXPIRING',
    anomalyTags: ['证照 30 天内到期', '近 90 天有 2 次投诉'],
  }),
  makeAuditItem({
    merchantId: 'm_expired',
    name: '李*粮油',
    industry: '粮油',
    certStatus: 'EXPIRED',
    anomalyTags: ['证照已过期'],
  }),
  makeAuditItem({
    merchantId: 'm_valid',
    name: '王*果园',
    industry: '生鲜',
    certStatus: 'VALID',
    creditScore: 92,
  }),
  makeAuditItem({
    merchantId: 'm_review',
    name: '赵*水产',
    industry: '生鲜',
    certStatus: 'UNDER_REVIEW',
    creditScore: 70,
    anomalyTags: ['年检待复核'],
  }),
]

/** 契约 `MerchantArchive` 样本:证照 / 处罚 / 抽检三个分区都有内容 */
const ARCHIVE: MerchantArchive = {
  merchantId: 'm_expiring',
  name: '张*饭馆',
  category: '餐饮',
  license: { licenseNo: '91130100**********', validTo: '2026-12-31' },
  punishments: ['2026-03-01 未按规定公示价目表（警告）'],
  inspections: ['2026-05-20 抽检合格'],
  creditScore: 65,
  anomalyTags: ['证照 30 天内到期'],
}

/** 服务端分页总数:45 > 20,足以出现 3 页,用于验证分页与页码归 1 */
const AUDIT_TOTAL = 45

/** 响应信封(`services/_common/openapi.yaml` 的 Envelope) */
const envelope = (code: number, data: unknown = null, traceId?: string) => ({
  code,
  message: code === 0 ? 'ok' : '业务失败',
  data,
  ...(traceId === undefined ? {} : { traceId }),
})

/** 一页响应:本页条目原样返回(用例断言的是请求参数,不是服务端切片) */
const pageOf = (items: readonly MerchantAuditItem[], total: number): AuditPage => ({
  list: [...items],
  total,
  page: 1,
  pageSize: SUPERVISE_ARCHIVES_PAGE_SIZE,
})

/** 全部请求 URL(按发生顺序),用于断言筛选参数与页码 */
const requests: string[] = []

interface TransportFixture {
  readonly items?: readonly MerchantAuditItem[]
  readonly total?: number
  /** 一店一档的 `archive`;`null` 表示响应没有档案字段(取不到数据) */
  readonly archive?: MerchantArchive | null
  /** 列表请求失败:forbidden(403 + 业务码 2002,带 traceId)或 http(503) */
  readonly auditFailure?: 'forbidden' | 'http'
  /** 抽屉档案请求失败:forbidden(403 + 业务码 2002,带 traceId) */
  readonly detailFailure?: 'forbidden'
  /**
   * 是否按请求里的 `certStatus` 过滤样本:缺省 false(所有既有用例只看请求参数,响应恒为全量)。
   * 地址栏用例打开它,以便「不筛选时四条都在 / 筛选后只剩对应那条」能落到渲染结果上断言,
   * 而不是只断言请求参数(任务 3.2 的「按未筛选渲染」)。
   */
  readonly filterByCertStatus?: boolean
}

/**
 * 注入内存传输:按路径分流到两条既有端点。
 * URL 里不带 base(测试环境未配置 VITE_API_BASE_URL),故直接用 `new URL(url, 'http://localhost')` 解析。
 */
function installTransport({
  items = AUDIT_ITEMS,
  total = AUDIT_TOTAL,
  archive = ARCHIVE,
  auditFailure,
  detailFailure,
  filterByCertStatus = false,
}: TransportFixture = {}): void {
  setTransportAdapter(async (config) => {
    requests.push(config.url)
    const url = new URL(config.url, 'http://localhost')

    if (url.pathname === '/cred/merchants/audit') {
      if (auditFailure === 'forbidden') {
        // 业务码 2002 → ApiError.kind = 'forbidden';traceId 必须一路带到页面(任务 5.1)
        return {
          status: 403,
          data: {
            code: 2002,
            message: '无权查看核验列表',
            data: null,
            traceId: 'trace-archives-list-403',
          },
        }
      }
      if (auditFailure === 'http') {
        // 信封 code=0 但 HTTP 非 2xx → ApiError.kind = 'http'(对照:不是受限)
        return { status: 503, data: envelope(0, null) }
      }
      // 需要看渲染结果时按请求参数过滤:没有 certStatus 即全量,便于断言「未筛选」的呈现
      const certStatus = url.searchParams.get('certStatus')
      const matched =
        filterByCertStatus && certStatus !== null
          ? items.filter((item) => item.certStatus === certStatus)
          : items
      return {
        status: 200,
        data: envelope(0, pageOf(matched, filterByCertStatus ? matched.length : total)),
      }
    }

    if (url.pathname.startsWith('/cred/merchants/')) {
      if (detailFailure === 'forbidden') {
        return {
          status: 403,
          data: {
            code: 2002,
            message: '无权查看该商户档案',
            data: null,
            traceId: 'trace-archive-detail-403',
          },
        }
      }
      const detail: MerchantDetail = archive == null ? {} : { archive }
      return { status: 200, data: envelope(0, detail) }
    }

    return { status: 200, data: envelope(3006, null) }
  })
}

/** 最后一次核验列表请求的查询参数 */
function lastAuditParams(): URLSearchParams {
  const auditUrls = requests.filter(
    (url) => new URL(url, 'http://localhost').pathname === '/cred/merchants/audit',
  )
  const last = auditUrls[auditUrls.length - 1]
  if (last === undefined) throw new Error('页面没有发出核验列表请求')
  return new URL(last, 'http://localhost').searchParams
}

/** 列表区域的四态容器(切换状态时同一节点) */
const listRegion = (): HTMLElement => screen.getByTestId('supervise-archives-list')

/** 数据行(antd Table 把 rowKey 写在 `data-row-key` 上) */
function rowOf(merchantId: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tr[data-row-key="${merchantId}"]`)
  if (row === null) throw new Error(`没有渲染商户 ${merchantId} 的数据行`)
  return row
}

/** 地址栏探针:把 `location.search` 渲染成文本,供「筛选是否写回地址栏」断言 */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-search">{location.search}</div>
}

/**
 * 以指定地址栏入口渲染页面:缺省不带查询参数,下钻用例传 `?certStatus=`。
 * 查询客户端缺省为用例统一的 `{ retry: 0 }`(新鲜期沿用生产缺省 30s);
 * 只有「清空筛选必须重新取数」那条用例显式传 `staleTime: 0`,让缓存不再命中。
 */
function renderPage(
  initialEntries: readonly string[] = ['/supervise/archives'],
  clientOptions: CreateQueryClientOptions = { retry: 0 },
) {
  return render(
    <QueryClientProvider client={createQueryClient(clientOptions)}>
      <MemoryRouter initialEntries={[...initialEntries]}>
        <SuperviseArchivesPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 等到列表成功态:后续断言都在真实数据上做 */
async function waitForRows(): Promise<void> {
  await waitFor(
    () => expect(listRegion().dataset.state).toBe('success'),
    { timeout: WAIT_TIMEOUT },
  )
  expect(screen.getByTestId('supervise-archives-table')).toBeTruthy()
}

afterEach(() => {
  cleanup()
  requests.length = 0
  setTransportAdapter(null)
})

describe('任务 1.2 · 证照状态徽章与异常标签(spec Scenario 临期证照可辨识)', () => {
  it(
    'EXPIRING 行以「临期」warning 徽章呈现并附逐条渲染的异常标签,EXPIRED 为「已过期」error',
    async () => {
      installTransport()
      renderPage()
      await waitForRows()

      // Scenario 断言 1:临期行以临期语义徽章呈现
      const expiringRow = rowOf('m_expiring')
      const expiringBadge = within(expiringRow).getByTestId('audit-cert-status')
      expect(expiringBadge.textContent).toBe('临期')
      expect(expiringBadge.dataset.tone).toBe('warning')
      expect(expiringBadge.dataset.certStatus).toBe('EXPIRING')

      // Scenario 断言 2:该行附异常标签,且 anomalyTags 逐条渲染(不合并、不截断)
      expect(
        within(expiringRow)
          .getAllByTestId('audit-anomaly-tag')
          .map((tag) => tag.textContent),
      ).toEqual(['证照 30 天内到期', '近 90 天有 2 次投诉'])

      // 过期行:与临期不同的语义档位,仍然可辨识
      const expiredRow = rowOf('m_expired')
      const expiredBadge = within(expiredRow).getByTestId('audit-cert-status')
      expect(expiredBadge.textContent).toBe('已过期')
      expect(expiredBadge.dataset.tone).toBe('error')
      expect(
        within(expiredRow)
          .getAllByTestId('audit-anomaly-tag')
          .map((tag) => tag.textContent),
      ).toEqual(['证照已过期'])
    },
    IT_TIMEOUT,
  )

  it(
    'VALID / UNDER_REVIEW 也有明确呈现;anomalyTags 为空数组时不渲染空标签容器',
    async () => {
      installTransport()
      renderPage()
      await waitForRows()

      const validRow = rowOf('m_valid')
      expect(within(validRow).getByTestId('audit-cert-status').textContent).toBe('有效')
      expect(within(validRow).getByTestId('audit-cert-status').dataset.tone).toBe('success')
      // 无异常:不渲染标签容器,也不渲染任何标签(空容器会让「无异常」看起来像加载失败)
      expect(within(validRow).queryByTestId('audit-anomaly-tags')).toBeNull()
      expect(within(validRow).queryAllByTestId('audit-anomaly-tag')).toHaveLength(0)

      const reviewRow = rowOf('m_review')
      expect(within(reviewRow).getByTestId('audit-cert-status').textContent).toBe('核验中')
      expect(within(reviewRow).getByTestId('audit-cert-status').dataset.tone).toBe('primary')
    },
    IT_TIMEOUT,
  )
})

describe('任务 1.1 · 筛选与分页(spec Scenario 筛选组合生效)', () => {
  it(
    '初始请求按第 1 页与固定页大小取数,未选筛选不带参数',
    async () => {
      installTransport()
      renderPage()
      await waitForRows()

      const params = lastAuditParams()
      expect(params.get('page')).toBe('1')
      expect(params.get('pageSize')).toBe(String(SUPERVISE_ARCHIVES_PAGE_SIZE))
      // 未选筛选:参数消失,而不是下发空串
      expect(params.get('industry')).toBeNull()
      expect(params.get('certStatus')).toBeNull()
      expect(params.get('keyword')).toBeNull()
    },
    IT_TIMEOUT,
  )

  it(
    '行业与证照状态、关键词三条件同时生效,且每次筛选变化都把页码重置为 1',
    async () => {
      installTransport()
      renderPage()
      await waitForRows()

      const pagination = (): HTMLElement => screen.getByTestId('supervise-archives-pagination')
      const activePageTitle = (): string | null | undefined =>
        pagination().querySelector('.ant-pagination-item-active')?.getAttribute('title')
      const goToSecondPage = async (): Promise<void> => {
        fireEvent.click(within(pagination()).getByTitle('2'))
        await waitFor(
          () => {
            expect(lastAuditParams().get('page')).toBe('2')
            expect(activePageTitle()).toBe('2')
          },
          { timeout: WAIT_TIMEOUT },
        )
      }

      // 1) 先翻到第 2 页,确保后续的「归 1」不是恒真
      await goToSecondPage()

      // 2) 选行业:行业参数下发,页码从 2 归 1(请求参数与受控分页的激活项一起断言)
      fireEvent.change(screen.getByRole('textbox', { name: '行业' }), {
        target: { value: '餐饮' },
      })
      await waitFor(
        () => {
          const params = lastAuditParams()
          expect(params.get('industry')).toBe('餐饮')
          expect(params.get('page')).toBe('1')
          expect(listRegion().dataset.state).toBe('success')
          expect(activePageTitle()).toBe('1')
        },
        { timeout: WAIT_TIMEOUT },
      )

      // 3) 再翻到第 2 页,选证照状态:第二个条件也生效,页码再次归 1
      await goToSecondPage()
      fireEvent.change(screen.getByRole('combobox', { name: '证照状态' }), {
        target: { value: 'EXPIRING' },
      })
      await waitFor(
        () => {
          const params = lastAuditParams()
          expect(params.get('industry')).toBe('餐饮')
          expect(params.get('certStatus')).toBe('EXPIRING')
          expect(params.get('page')).toBe('1')
          expect(activePageTitle()).toBe('1')
        },
        { timeout: WAIT_TIMEOUT },
      )

      // 4) 再翻到第 2 页,填关键词:三条件同时出现在同一次请求里,页码仍归 1
      await goToSecondPage()
      fireEvent.change(screen.getByRole('textbox', { name: '关键词' }), {
        target: { value: '张记' },
      })
      await waitFor(
        () => {
          const params = lastAuditParams()
          expect(params.get('industry')).toBe('餐饮')
          expect(params.get('certStatus')).toBe('EXPIRING')
          expect(params.get('keyword')).toBe('张记')
          expect(params.get('page')).toBe('1')
          expect(params.get('pageSize')).toBe(String(SUPERVISE_ARCHIVES_PAGE_SIZE))
          expect(activePageTitle()).toBe('1')
        },
        { timeout: WAIT_TIMEOUT },
      )
    },
    IT_TIMEOUT,
  )
})

describe('任务 3.2 · 地址栏参数 → 初始筛选(design.md D4 / spec Scenario 从证照临期卡下钻)', () => {
  /** 证照状态下拉:FilterBar 用原生 select,`value` 即当前筛选 */
  const certStatusSelect = (): HTMLSelectElement =>
    screen.getByRole('combobox', { name: '证照状态' }) as HTMLSelectElement

  /** 当前地址栏(由探针读 `location.search`) */
  const locationSearch = (): string => screen.getByTestId('location-search').textContent ?? ''

  /** 全部核验列表请求的查询参数(按发生顺序) */
  const auditParams = (): URLSearchParams[] =>
    requests
      .filter((url) => new URL(url, 'http://localhost').pathname === '/cred/merchants/audit')
      .map((url) => new URL(url, 'http://localhost').searchParams)

  /** 当前渲染的数据行编号(按 DOM 顺序):判断列表按哪组筛选出结果 */
  const rowKeys = (): (string | null)[] =>
    Array.from(document.querySelectorAll('tr[data-row-key]')).map((row) =>
      row.getAttribute('data-row-key'),
    )

  it(
    '从 ?certStatus=EXPIRING 直接进入:下拉初值为 EXPIRING、地址栏保留参数、首屏每次列表请求都带该筛选',
    async () => {
      // 打开按参数过滤样本,便于同时断言「列表只呈现该筛选的结果」
      installTransport({ filterByCertStatus: true })
      renderPage(['/supervise/archives?certStatus=EXPIRING'])
      await waitForRows()

      // 下拉初值直接是地址栏里的合法枚举,用户不必再选一次
      expect(certStatusSelect().value).toBe('EXPIRING')
      expect(certStatusSelect().selectedOptions[0].textContent).toBe('临期')
      // spec Scenario「从证照临期卡下钻」:进入 R-02 后地址栏保留该参数
      expect(locationSearch()).toBe('?certStatus=EXPIRING')

      // 首屏第一次请求就带筛选(不是先发一次全量再补一次),因此每次请求都必须含该值
      const params = auditParams()
      expect(params.length).toBeGreaterThan(0)
      for (const one of params) {
        expect(one.get('certStatus')).toBe('EXPIRING')
        expect(one.get('page')).toBe('1')
        expect(one.get('pageSize')).toBe(String(SUPERVISE_ARCHIVES_PAGE_SIZE))
      }

      // 渲染结果同样是筛选后的:只剩临期档案,其余三条不出现
      expect(rowKeys()).toEqual(['m_expiring'])
    },
    IT_TIMEOUT,
  )

  it(
    '?certStatus=BOGUS 按未筛选处理:下拉为「全部」,请求不带 certStatus,列表为全量',
    async () => {
      installTransport({ filterByCertStatus: true })
      renderPage(['/supervise/archives?certStatus=BOGUS'])
      await waitForRows()

      // 非法值不进入筛选:下拉停在「全部」,不拿 BOGUS 去匹配枚举
      expect(certStatusSelect().value).toBe('')
      expect(certStatusSelect().selectedOptions[0].textContent).toBe('全部')

      // 未筛选 = 参数消失:既不下发 BOGUS,也不下发空串
      const params = auditParams()
      expect(params.length).toBeGreaterThan(0)
      for (const one of params) {
        expect(one.get('certStatus')).toBeNull()
        expect([...one.keys()].sort()).toEqual(['page', 'pageSize'])
      }

      // 「按未筛选渲染」落到渲染结果:四条样本都在,不是被非法值筛空的列表
      expect(rowKeys()).toHaveLength(AUDIT_ITEMS.length)
    },
    IT_TIMEOUT,
  )

  it(
    '页面内改动证照状态后写回地址栏;选「全部」按未筛选重新取数,行业 / 关键词不进地址栏',
    async () => {
      // 本用例单独把新鲜期设为 0:清空筛选后查询键回到首屏已取过的未筛选键时必然重新取数,
      // 这样「清空 → 按未筛选重取」才是可执行断言;其余用例仍用生产缺省的 30s 新鲜期。
      installTransport({ filterByCertStatus: true })
      renderPage(['/supervise/archives'], { retry: 0, staleTime: 0 })
      await waitForRows()
      expect(rowKeys()).toHaveLength(AUDIT_ITEMS.length)

      // 选中一个合法状态:地址栏与请求同步更新,列表只剩该状态的档案
      fireEvent.change(certStatusSelect(), { target: { value: 'EXPIRED' } })
      await waitFor(
        () => {
          expect(locationSearch()).toBe('?certStatus=EXPIRED')
          expect(lastAuditParams().get('certStatus')).toBe('EXPIRED')
        },
        { timeout: WAIT_TIMEOUT },
      )
      await waitFor(() => expect(rowKeys()).toEqual(['m_expired']), { timeout: WAIT_TIMEOUT })

      // 选「全部」:下拉与地址栏同时回到未筛选,并确实新发一次不带 certStatus 的请求,
      // 列表回到四条全量——四者一起断言,不靠「清空后没有请求」的空转循环。
      const beforeClear = auditParams().length
      fireEvent.change(certStatusSelect(), { target: { value: '' } })
      await waitFor(
        () => {
          // ① 下拉回「全部」 ② 地址栏移除参数
          expect(certStatusSelect().value).toBe('')
          expect(locationSearch()).toBe('')
        },
        { timeout: WAIT_TIMEOUT },
      )
      await waitFor(
        () => {
          // ③ 清空后确有新的未筛选请求(不是复用清空前的 EXPIRED 请求)
          const params = auditParams()
          expect(params.length).toBeGreaterThan(beforeClear)
          const latest = params[params.length - 1]
          expect(latest.get('certStatus')).toBeNull()
          expect([...latest.keys()].sort()).toEqual(['page', 'pageSize'])
        },
        { timeout: WAIT_TIMEOUT },
      )
      await waitFor(
        // ④ 渲染结果是未筛选的全量列表
        () => expect(rowKeys()).toHaveLength(AUDIT_ITEMS.length),
        { timeout: WAIT_TIMEOUT },
      )

      // 行业 / 关键词不属于下钻口径:改了只影响列表取数,地址栏始终保持空
      fireEvent.change(screen.getByRole('textbox', { name: '行业' }), {
        target: { value: '餐饮' },
      })
      await waitFor(() => expect(lastAuditParams().get('industry')).toBe('餐饮'), {
        timeout: WAIT_TIMEOUT,
      })
      expect(locationSearch()).toBe('')

      fireEvent.change(screen.getByRole('textbox', { name: '关键词' }), {
        target: { value: '张记' },
      })
      await waitFor(() => expect(lastAuditParams().get('keyword')).toBe('张记'), {
        timeout: WAIT_TIMEOUT,
      })
      expect(locationSearch()).toBe('')

      // 重置按钮:界面与地址栏一起回到未筛选(不动其他页面的缓存语义)
      fireEvent.change(certStatusSelect(), { target: { value: 'VALID' } })
      await waitFor(() => expect(locationSearch()).toBe('?certStatus=VALID'), {
        timeout: WAIT_TIMEOUT,
      })
      await waitFor(() => expect(rowKeys()).toEqual(['m_valid']), { timeout: WAIT_TIMEOUT })
      fireEvent.click(screen.getByTestId('supervise-archives-filter-reset'))
      await waitFor(
        () => {
          expect(locationSearch()).toBe('')
          expect(certStatusSelect().value).toBe('')
          expect((screen.getByRole('textbox', { name: '行业' }) as HTMLInputElement).value).toBe('')
          expect((screen.getByRole('textbox', { name: '关键词' }) as HTMLInputElement).value).toBe(
            '',
          )
        },
        { timeout: WAIT_TIMEOUT },
      )
      await waitFor(
        () => expect(rowKeys()).toHaveLength(AUDIT_ITEMS.length),
        { timeout: WAIT_TIMEOUT },
      )
    },
    IT_TIMEOUT,
  )
})

describe('任务 1.3 · 行点击抽屉展示档案(design D4 复用 ArchiveCard)', () => {
  it(
    '点击数据行打开抽屉,内含证照 / 处罚 / 抽检三个分区,数据来自既有端点 CRED-4',
    async () => {
      installTransport()
      renderPage()
      await waitForRows()

      fireEvent.click(rowOf('m_expiring'))

      const card = await screen.findByTestId('audit-archive-card', undefined, FIND_OPTIONS)
      // 三个分区:按证照 → 处罚 → 抽检顺序,且分区键取自 ArchiveCard 的 ArchiveSectionKey
      expect(
        Array.from(card.querySelectorAll('[data-section]')).map((node) =>
          node.getAttribute('data-section'),
        ),
      ).toEqual(['licenses', 'penalties', 'inspections'])
      expect(Array.from(card.querySelectorAll('h3')).map((node) => node.textContent)).toEqual([
        '证照',
        '处罚',
        '抽检',
      ])

      // 分区内容逐条来自 CRED-4 的 archive 字段
      expect(screen.getByText('91130100**********')).toBeTruthy()
      expect(screen.getByText('2026-12-31')).toBeTruthy()
      expect(screen.getByText('2026-03-01 未按规定公示价目表（警告）')).toBeTruthy()
      expect(screen.getByText('2026-05-20 抽检合格')).toBeTruthy()

      // 抽屉档案取自既有端点(CRED-4),没有新增详情接口
      expect(
        requests.some(
          (url) => new URL(url, 'http://localhost').pathname === '/cred/merchants/m_expiring',
        ),
      ).toBe(true)
    },
    IT_TIMEOUT,
  )

  it(
    '档案取不到时三分区原位呈空态,不编造静态档案',
    async () => {
      // 响应里没有 archive:三个分区都无数据
      installTransport({ archive: null })
      renderPage()
      await waitForRows()

      fireEvent.click(rowOf('m_valid'))

      const card = await screen.findByTestId('audit-archive-card', undefined, FIND_OPTIONS)
      // 分区节点与标题仍在(位置不变),内容为 ArchiveCard 的单分区空态
      expect(
        Array.from(card.querySelectorAll('[data-section]')).map((node) =>
          node.getAttribute('data-section'),
        ),
      ).toEqual(['licenses', 'penalties', 'inspections'])
      const emptySlots = Array.from(card.querySelectorAll('[data-empty]'))
      expect(emptySlots).toHaveLength(3)
      expect(emptySlots.map((slot) => slot.textContent)).toEqual(['暂无', '暂无', '暂无'])
    },
    IT_TIMEOUT,
  )
})

describe('任务 5.1 · 数据级受限与服务端拒绝可追溯(spec「监管越权分层与整页拦截分离」)', () => {
  it(
    '抽屉档案 forbidden:抽屉内呈现受限表达(原因 + traceId),列表与行保持可见',
    async () => {
      installTransport({ detailFailure: 'forbidden' })
      renderPage()
      await waitForRows()

      fireEvent.click(rowOf('m_expiring'))

      const notice = await screen.findByTestId('supervise-restricted', undefined, FIND_OPTIONS)
      expect(notice.getAttribute('role')).toBe('note')
      expect(within(notice).getByText(/无权查看该商户档案/)).toBeTruthy()
      expect(within(notice).getByTestId('supervise-restricted-trace-id').textContent).toBe(
        'trace-archive-detail-403',
      )

      // 受限只发生在抽屉内:列表区域仍成功,行与表格都还在(不整页拦截)
      expect(listRegion().dataset.state).toBe('success')
      expect(screen.getByTestId('supervise-archives-table')).toBeTruthy()
      expect(rowOf('m_expiring')).toBeTruthy()
      expect(screen.queryByText('无权限')).toBeNull()
      // 抽屉没有按有档案渲染
      expect(screen.queryByTestId('audit-archive-card')).toBeNull()
      expect(screen.getByTestId('supervise-archives-archive').dataset.state).toBe('forbidden')
    },
    IT_TIMEOUT,
  )

  it(
    '列表请求 forbidden:只把列表区域换成受限表达,页头与筛选仍在,不整页拦截',
    async () => {
      installTransport({ auditFailure: 'forbidden' })
      renderPage()

      await waitFor(
        () => expect(listRegion().dataset.state).toBe('forbidden'),
        { timeout: WAIT_TIMEOUT },
      )

      const notice = within(listRegion()).getByTestId('supervise-restricted')
      expect(notice.getAttribute('role')).toBe('note')
      expect(within(notice).getByText(/无权查看核验列表/)).toBeTruthy()
      expect(within(notice).getByTestId('supervise-restricted-trace-id').textContent).toBe(
        'trace-archives-list-403',
      )

      // 页头唯一 h1 与筛选条仍在;列表区域不按有数据渲染
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('全量档案核验')
      expect(screen.getByTestId('supervise-archives-filter')).toBeTruthy()
      expect(screen.queryByTestId('supervise-archives-table')).toBeNull()
      expect(screen.queryByText('无权限')).toBeNull()
    },
    IT_TIMEOUT,
  )

  it(
    '对照:http 503 仍走既有错误态,不出现受限表达',
    async () => {
      installTransport({ auditFailure: 'http' })
      renderPage()

      await waitFor(
        () => expect(listRegion().dataset.state).toBe('error'),
        { timeout: WAIT_TIMEOUT },
      )

      expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('核验列表加载失败')
      expect(screen.queryByTestId('supervise-restricted')).toBeNull()
      expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    },
    IT_TIMEOUT,
  )
})

describe('任务 1.1 · 空结果', () => {
  it(
    '本页无数据时呈现空态与清除筛选入口,不渲染分页',
    async () => {
      installTransport({ items: [], total: 0 })
      renderPage()

      await waitFor(
        () => expect(listRegion().dataset.state).toBe('empty'),
        { timeout: WAIT_TIMEOUT },
      )
      // 空态是「成功但无数据」,给可行动的清除入口
      expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('没有符合条件的档案')
      expect(screen.getByRole('button', { name: '清除筛选条件' })).toBeTruthy()
      // total=0 不渲染分页
      expect(screen.queryByTestId('supervise-archives-pagination')).toBeNull()
    },
    IT_TIMEOUT,
  )
})