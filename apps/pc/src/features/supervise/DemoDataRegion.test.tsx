import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import { Role, clearSession } from '@minsheng/shared'
import { AppRoutes } from '../../routes/router'
import { INFRA_ROUTES } from '../../routes/registry'
import type { InfraRoute } from '../../routes/registry'
import { useSessionStore } from '../../stores/sessionStore'
import { createQueryClient, toRequestState } from '../../query/client'
import type { PageParams } from '../../query'
import { DEMO_PAGE_SIZE, DemoDataRegion } from './DemoDataRegion'
import type { WalletFlow, WalletFlowPage } from './DemoDataRegion'

/**
 * 样例数据区域的路径取自基础设施路由登记（tasks 2.3、design.md D2）：
 * `/supervise/data-demo` 的字面量只在 `routes/registry.ts`，测试不从 `routes/paths.ts` 取第二份。
 */
function infraPath(kind: InfraRoute['kind']): string {
  const route = INFRA_ROUTES.find((candidate) => candidate.kind === kind)
  if (route === undefined) {
    throw new Error(`INFRA_ROUTES 缺少 kind=${kind} 的登记`)
  }
  return route.path
}

/** 监管工作台内的样例数据区域路径（登记项 `kind: 'demo'`） */
const DEMO_REGION_PATH = infraPath('demo')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setTransportAdapter(null)
  clearSession()
})

const envelope = (code: number, data: unknown = null): string =>
  JSON.stringify({ code, message: code === 0 ? 'ok' : '业务失败', data })

/** 五条流水:首屏 3 条(与骨架行数同构),第二页 2 条 */
const FLOWS: WalletFlow[] = [
  {
    flowId: 'flw_1',
    type: 'PAYROLL',
    direction: 'IN',
    amount: '3200.00',
    status: 'SUCCEEDED',
    occurredAt: '2026-01-15T10:30:00Z',
  },
  {
    flowId: 'flw_2',
    type: 'SERVICE_FEE',
    direction: 'OUT',
    amount: '12.80',
    status: 'SUCCEEDED',
    occurredAt: '2026-01-16T09:00:00Z',
  },
  {
    flowId: 'flw_3',
    type: 'REFUND',
    direction: 'IN',
    amount: '99.00',
    status: 'PENDING',
    occurredAt: '2026-01-17T11:00:00Z',
  },
  {
    flowId: 'flw_4',
    type: 'SPLIT',
    direction: 'OUT',
    amount: '58.00',
    status: 'SUCCEEDED',
    occurredAt: '2026-01-18T08:20:00Z',
  },
  {
    flowId: 'flw_5',
    type: 'OTHER',
    direction: 'IN',
    amount: '1.00',
    status: 'FAILED',
    occurredAt: '2026-01-19T12:00:00Z',
  },
]

/** 分页结构:与 ACC-10 `GET /acc/wallet/flows` 的 data 同形(类型取自端点函数的返回类型) */
const flowPage = (page: number): WalletFlowPage => ({
  list: FLOWS.slice((page - 1) * DEMO_PAGE_SIZE, page * DEMO_PAGE_SIZE),
  total: FLOWS.length,
  page,
  pageSize: DEMO_PAGE_SIZE,
})

const emptyPage: WalletFlowPage = { list: [], total: 0, page: 1, pageSize: DEMO_PAGE_SIZE }

/** 注入的取数函数签名:与生产路径同形(查询层的统一分页约定入参) */
type LoadFlowPage = (params: PageParams) => Promise<WalletFlowPage>

const region = (): HTMLElement => screen.getByTestId('demo-region')

/** 从请求 URL 取页码(缺省第 1 页),用于断言翻页确实换了分页参数 */
const pageOf = (url: string): number => Number(/[?&]page=(\d+)/.exec(url)?.[1] ?? '1')

/**
 * 结构快照:表头行 / 表头单元格 / 数据行 / 每行列数。
 * 排除 antd 的隐藏测量行(aria-hidden 的那一行不承载内容)。
 */
function tableShape(element: HTMLElement) {
  const table = element.querySelector('table')
  if (table === null) return null
  const bodyRows = Array.from(table.querySelectorAll('tbody tr')).filter(
    (row) => row.getAttribute('aria-hidden') !== 'true',
  )
  return {
    headerRows: table.querySelectorAll('thead tr').length,
    headerCells: table.querySelectorAll('thead th').length,
    bodyRows: bodyRows.length,
    cellsPerRow: bodyRows.map((row) => row.querySelectorAll('td').length),
  }
}

/** 测试注入独立查询客户端(关闭自动重试),避免用例之间共享缓存与重试计数 */
const renderRegion = (load?: LoadFlowPage) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter>
        <DemoDataRegion load={load} />
      </MemoryRouter>
    </QueryClientProvider>,
  )

/**
 * 等待预算(仅放宽,不动断言):全量用例 + v8 覆盖率插桩的负载下,请求 settle 与
 * antd Table 渲染都明显慢于隔离运行,默认 5s 的用例级预算会被打满(实测 7.9s)。
 * 故「首屏骨架→数据」这条单给 20s(其内部 waitFor 用默认 1000ms 窗口即可,
 * 实测失败点是用例级预算而非内部查找);「注入传输适配器」「懒加载路由 chunk」
 * 这两条内部 findBy* 显式给 8s,用例级预算同步给 20s(内层 8s 必须先于用例级预算)。
 * 其余用例保持默认 5s(add-frontend-api-layer 任务 1.1 / 4.4)。
 */
describe('示例数据区域 · 四态可分别显形(tasks 3.3 / 4.4)', () => {
  it('首屏渲染骨架屏,内容到达后同一容器的行列结构不变(spec:首屏加载不发生布局跳动)', async () => {
    const load = vi.fn<LoadFlowPage>(() => Promise.resolve(flowPage(1)))
    renderRegion(load)

    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('loading')
    const shapeBefore = tableShape(regionBefore)
    expect(shapeBefore).toEqual({
      headerRows: 1,
      headerCells: 3,
      bodyRows: 3,
      cellsPerRow: [3, 3, 3],
    })

    await waitFor(() => expect(region().dataset.state).toBe('success'))

    // 同一容器节点:状态切换不重建区域,已渲染元素不位移
    expect(region()).toBe(regionBefore)
    // 骨架与数据态同构:表头行数 / 列数 / 数据行数 / 每行列数一致
    expect(tableShape(region())).toEqual(shapeBefore)
    expect(screen.getByTestId('demo-region-table')).toBeTruthy()
  }, 20_000)

  it('请求失败呈现错误态:失败原因 + 重试动作,点击重试会再次发起请求(spec:请求失败给出可行动作)', async () => {
    const load = vi
      .fn<LoadFlowPage>()
      .mockRejectedValueOnce(new ApiError('网关不可达', { kind: 'network' }))
      .mockResolvedValueOnce(flowPage(1))
    renderRegion(load)

    expect(await screen.findByText('网关不可达')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    // 不是空白、也不是无限加载
    expect(region().querySelector('table')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByText('flw_1')).toBeTruthy()
  })

  it('非 ApiError 的异常也落错误态(仍给可展示原因与重试)', async () => {
    renderRegion(() => Promise.reject(new Error('取数线程池拒绝')))

    expect(await screen.findByText('取数线程池拒绝')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('无权限呈现无权限态与返回入口,不渲染数据表格(spec:无权限不呈现为空白)', async () => {
    renderRegion(() =>
      Promise.reject(new ApiError('无权访问钱包流水', { kind: 'forbidden', code: 2002 })),
    )

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(screen.getByText('无权访问钱包流水')).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回工作台' })).toBeTruthy()
    // 不空白 / 不弹窗 / 不按有权限渲染
    expect(region().textContent).not.toBe('')
    expect(region().querySelector('table')).toBeNull()
    expect(screen.queryByTestId('demo-region-table')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('空列表呈现空态与重新加载动作,而非空白', async () => {
    renderRegion(() => Promise.resolve(emptyPage))

    expect(await screen.findByText('该区域暂无数据')).toBeTruthy()
    expect(region().dataset.state).toBe('empty')
    expect(screen.getByRole('button', { name: '重新加载' })).toBeTruthy()
  })

  it('请求态映射:有数据即成功态(缺省不判空),加载与失败各自成态', () => {
    expect(
      toRequestState({ isPending: false, isError: false, error: null, data: flowPage(1) }),
    ).toEqual({ status: 'success', data: flowPage(1) })
    expect(toRequestState({ isPending: true, isError: false, error: null, data: undefined })).toEqual({
      status: 'loading',
    })
    expect(
      toRequestState({
        isPending: false,
        isError: true,
        error: new ApiError('无权访问', { kind: 'forbidden', code: 2002 }),
        data: undefined,
      }),
    ).toEqual({ status: 'forbidden', message: '无权访问' })
  })

  it('生产路径经查询层调用 ACC 业务端点 /acc/wallet/flows,首屏带 page=1 与页大小', async () => {
    const urls: string[] = []
    setTransportAdapter(async (config) => {
      urls.push(config.url)
      return { status: 200, data: envelope(0, flowPage(pageOf(config.url))) }
    })

    renderRegion()

    expect(await screen.findByText('flw_1', undefined, { timeout: 8000 })).toBeTruthy()
    expect(region().dataset.state).toBe('success')
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('/acc/wallet/flows')
    expect(urls[0]).toContain('page=1')
    expect(urls[0]).toContain(`pageSize=${DEMO_PAGE_SIZE}`)
    expect(screen.getByText(`第 1 页 / 每页 ${DEMO_PAGE_SIZE} 条 / 共 ${FLOWS.length} 条`)).toBeTruthy()
  }, 20_000)

  it('翻页:下一页携带 page=2,回翻已缓存的第 1 页不重复请求(spec:翻页不重复请求)', async () => {
    const urls: string[] = []
    setTransportAdapter(async (config) => {
      urls.push(config.url)
      return { status: 200, data: envelope(0, flowPage(pageOf(config.url))) }
    })

    renderRegion()

    expect(await screen.findByText('flw_1', undefined, { timeout: 8000 })).toBeTruthy()
    expect(urls).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))

    expect(await screen.findByText('flw_4', undefined, { timeout: 8000 })).toBeTruthy()
    expect(urls).toHaveLength(2)
    expect(urls[1]).toContain('/acc/wallet/flows')
    expect(urls[1]).toContain('page=2')
    expect(urls[1]).toContain(`pageSize=${DEMO_PAGE_SIZE}`)
    expect(
      screen.getByText(`第 2 页 / 每页 ${DEMO_PAGE_SIZE} 条 / 共 ${FLOWS.length} 条`),
    ).toBeTruthy()
    // 第 1 页的流水已不在当前页
    expect(screen.queryByText('flw_1')).toBeNull()

    // 回翻:第 1 页命中缓存,不再发请求
    fireEvent.click(screen.getByRole('button', { name: '上一页' }))

    await waitFor(() => expect(screen.getByText('flw_1')).toBeTruthy())
    expect(urls).toHaveLength(2)
  }, 20_000)

  it('业务码 2002 经 request() 落无权限态,而不是错误态', async () => {
    setTransportAdapter(async () => ({ status: 200, data: envelope(2002) }))

    renderRegion()

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
  })
})

describe('示例数据区域的路由挂载点', () => {
  it('挂在监管工作台的 /supervise/data-demo 子路由下', async () => {
    // 守卫按角色集合判定:经 sessionStore 登录,令牌与角色同写(shared auth 为事实源)
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [Role.REGULATOR],
      primaryRole: Role.REGULATOR,
    })
    setTransportAdapter(async (config) => ({
      status: 200,
      data: envelope(0, flowPage(pageOf(config.url))),
    }))

    render(
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <MemoryRouter initialEntries={[DEMO_REGION_PATH]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // 布局是懒加载 chunk,jsdom 下首次解析慢于 findBy 默认窗口
    expect(
      await screen.findByRole('heading', { name: '监管工作台布局' }, { timeout: 8000 }),
    ).toBeTruthy()
    expect(await screen.findByTestId('demo-region')).toBeTruthy()
    // 登记值锁定不动:/supervise/data-demo 仍是注册表里的样例路由(tasks 2.3)
    expect(DEMO_REGION_PATH).toBe('/supervise/data-demo')
  }, 20_000)
})