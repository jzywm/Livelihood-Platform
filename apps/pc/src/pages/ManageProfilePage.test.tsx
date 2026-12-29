/**
 * M-03 档案与价目表维护页面用例(openspec 变更 add-manage-backoffice-pages ·
 * 任务 2.1 / 2.2;spec `manage-backoffice` 的「档案与价目表维护」)。
 *
 * 覆盖:
 * - 页面壳:唯一 `h1`「档案与价目表维护」,页面根不是 `<main>`;
 * - 两个数据区各自四态:档案 / 价目表各自的加载、空、错误、无权限;
 * - 2.1 保存经意图层:档案与价目表写函数分别收到非空 `intentKey`(带场景前缀);
 *   双击同一表单提交复用同一把键;保存成功展示可核对的服务端结果;
 * - 2.1 未改动不提交:未改动 / 改了又改回时,点保存 MUST NOT 调用写函数;
 * - 2.2 生效范围提示:价目表区在**保存前**就展示「将反映到一店一档公示页」,
 *   保存成功后再给版本与更新时间;
 * - 价目表行增删、名称必填与价格有效性校验。
 *
 * 取数替身:只替换 `features/manage/profile/data` 的四个函数(两个读 hook、两个写函数),
 * 表单 / 四态容器 / 意图层都用真实实现——本文件要驱动的是「判脏 → 意图键 → 写函数 →
 * 结果提示」这条页面行为,而不是端点参数映射。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  ApiError,
  toEmpty,
  toError,
  toForbidden,
  toLoading,
  toSuccess,
} from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type {
  MerchantProfile,
  PriceListDetail,
  PriceListUpdateResult,
  MerchantProfileUpdateResult,
} from '../features/manage/profile/data'
import {
  saveMerchantProfile,
  savePriceList,
  useMerchantProfile,
  usePriceList,
} from '../features/manage/profile/data'
import { ManageProfilePage } from './ManageProfilePage'
import { useSessionStore } from '../stores/sessionStore'

// 只替换取数与写函数:页面、表单、四态容器与意图层用真实实现,类型导入在编译期被擦除
vi.mock('../features/manage/profile/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/manage/profile/data')>()
  return {
    ...actual,
    useMerchantProfile: vi.fn(),
    usePriceList: vi.fn(),
    saveMerchantProfile: vi.fn(),
    savePriceList: vi.fn(),
  }
})

const MERCHANT_ID = 'mer_202601001'

/** CRED-5 一店一档聚合(只取本页用到的档案主体与价目表上下文) */
const DETAIL: MerchantProfile = {
  archive: {
    merchantId: MERCHANT_ID,
    name: '张*农资',
    category: '农资',
    license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
    punishments: [],
    inspections: [],
    complaintRate: 0.01,
    reviewRate: 0.96,
    creditScore: 92,
  },
  priceList: {
    items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
    version: 4,
    updatedAt: '2026-01-15T10:30:00Z',
  },
  commitment: { status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' },
  ageGate: { restricted: false, updatedAt: '2026-01-15T10:30:00Z' },
}

/** CRED-6 价目表查询结果(含版本与历史) */
const PRICE_LIST: PriceListDetail = {
  items: [
    { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
    { name: '复合肥', price: '120' },
  ],
  version: 4,
  updatedAt: '2026-01-15T10:30:00Z',
  history: [{ version: 3, updatedAt: '2026-01-08T09:00:00Z' }],
}

/** 服务端成功返回:页面据此展示「可核对」的更新时间 / 版本 */
const SAVED_PROFILE: MerchantProfileUpdateResult = {
  merchantId: MERCHANT_ID,
  updatedAt: '2026-01-20T10:00:00Z',
}
const SAVED_UPDATED_AT = '2026-01-20T10:00:00Z'

/** 让档案查询返回指定四态;返回本次的重试函数供点击断言 */
function serveProfile(
  state: RequestState<MerchantProfile>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> {
  vi.mocked(useMerchantProfile).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 让价目表查询返回指定四态 */
function servePriceList(
  state: RequestState<PriceListDetail>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> {
  vi.mocked(usePriceList).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 渲染被测页面:路由只用于四态容器缺省的「返回工作台」链接 */
function renderPage() {
  return render(
    <MemoryRouter>
      <ManageProfilePage merchantId={MERCHANT_ID} />
    </MemoryRouter>,
  )
}

/** 简易 deferred:控制写函数何时返回,用于验证双击复用同一把意图键 */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const archiveRegion = (): HTMLElement => screen.getByTestId('manage-profile-archive')
const priceRegion = (): HTMLElement => screen.getByTestId('manage-profile-price-list')

beforeEach(() => {
  vi.mocked(useMerchantProfile).mockReset()
  vi.mocked(usePriceList).mockReset()
  vi.mocked(saveMerchantProfile).mockReset()
  vi.mocked(savePriceList).mockReset()

  serveProfile(toSuccess(DETAIL))
  servePriceList(toSuccess(PRICE_LIST))

  vi.mocked(saveMerchantProfile).mockResolvedValue(SAVED_PROFILE)
  vi.mocked(savePriceList).mockImplementation(
    async (_merchantId, body): Promise<PriceListUpdateResult> => ({
      items: body.items,
      version: body.version + 1,
      updatedAt: SAVED_UPDATED_AT,
    }),
  )
})

afterEach(() => {
  cleanup()
  // 意图层会写 sessionStorage 的 msz:intent:* 白名单键;用例间隔离,避免恢复上次的未知意图
  window.sessionStorage.clear()
  // 会话身份与商户编号是两个概念:用例间复位,避免「会话有 userId」泄漏到后续渲染
  useSessionStore.setState({ userId: null })
})

describe('页面壳', () => {
  it('渲染后唯一 h1 为「档案与价目表维护」,页面根不是 <main>', () => {
    const { container } = renderPage()

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('档案与价目表维护')

    expect(container.querySelector('main')).toBeNull()
    expect(screen.getByTestId('manage-profile-page').tagName).toBe('DIV')
  }, 20_000)

  it('没有当前商户编号时不调用查询 hook,给出可理解说明而不是永久骨架', () => {
    render(
      <MemoryRouter>
        <ManageProfilePage />
      </MemoryRouter>,
    )

    // 未就绪分支在查询 hook 之前返回:查询与写函数都零调用
    expect(useMerchantProfile).not.toHaveBeenCalled()
    expect(usePriceList).not.toHaveBeenCalled()
    expect(saveMerchantProfile).not.toHaveBeenCalled()
    expect(savePriceList).not.toHaveBeenCalled()
    expect(screen.getByText(/未获取到当前商户编号/)).toBeTruthy()
  })

  it('会话有 userId 但无 merchantId 时不回落:查询/写函数零调用', () => {
    // 父 agent 裁决 D8:登录主体 userId 不得冒充商户主体 merchantId
    useSessionStore.setState({ userId: 'acc_1001' })

    render(
      <MemoryRouter>
        <ManageProfilePage />
      </MemoryRouter>,
    )

    expect(useMerchantProfile).not.toHaveBeenCalled()
    expect(usePriceList).not.toHaveBeenCalled()
    expect(saveMerchantProfile).not.toHaveBeenCalled()
    expect(savePriceList).not.toHaveBeenCalled()
    expect(screen.getByText(/未获取到当前商户编号/)).toBeTruthy()
    expect(screen.queryByRole('form', { name: '商户档案维护表单' })).toBeNull()
  })

  it.each(['../etc', 'a/b', 'm.1', 'a'.repeat(65)])(
    '非法 merchantId「%s」同样按未就绪处理,查询/写函数零调用',
    (merchantId) => {
      render(
        <MemoryRouter>
          <ManageProfilePage merchantId={merchantId} />
        </MemoryRouter>,
      )

      expect(useMerchantProfile).not.toHaveBeenCalled()
      expect(usePriceList).not.toHaveBeenCalled()
      expect(saveMerchantProfile).not.toHaveBeenCalled()
      expect(savePriceList).not.toHaveBeenCalled()
      expect(screen.getByText(/未获取到当前商户编号/)).toBeTruthy()
    },
  )
})

describe('档案成功态与两个数据区(任务 2.1)', () => {
  it('档案主体信息、维护表单与价目表编辑区同屏呈现', () => {
    renderPage()

    expect(archiveRegion().dataset.state).toBe('success')
    expect(priceRegion().dataset.state).toBe('success')

    // 只读上下文取 CRED-5 已有字段;维护字段不伪造回显
    const summary = screen.getByTestId('manage-profile-archive-summary')
    expect(within(summary).getByText('张*农资')).toBeTruthy()
    expect(within(summary).getByText('农资')).toBeTruthy()
    expect(within(summary).getByText('91130100**********')).toBeTruthy()
    expect(within(summary).getByText('2030-12-31')).toBeTruthy()
    expect(screen.getByTestId('manage-profile-archive-no-echo')).toBeTruthy()

    // 两个表单各自可访问,字段初值为空(契约无回显)
    expect(screen.getByRole('form', { name: '商户档案维护表单' })).toBeTruthy()
    expect(screen.getByRole('form', { name: '价目表维护表单' })).toBeTruthy()
    expect((screen.getByLabelText('经营范围') as HTMLTextAreaElement).value).toBe('')
    expect((screen.getByLabelText('联系方式') as HTMLInputElement).value).toBe('')
  })
})

describe('档案区四态', () => {
  it('加载:骨架与档案区同容器,价目表不受影响', () => {
    serveProfile(toLoading<MerchantProfile>())
    renderPage()

    expect(archiveRegion().dataset.state).toBe('loading')
    expect(within(archiveRegion()).getByTestId('manage-profile-archive-skeleton')).toBeTruthy()
    expect(priceRegion().dataset.state).toBe('success')
  })

  it('空:原位显示「暂无档案数据」,不冒充错误态', () => {
    serveProfile(toEmpty<MerchantProfile>())
    renderPage()

    expect(archiveRegion().dataset.state).toBe('empty')
    expect(within(archiveRegion()).getByText('暂无档案数据')).toBeTruthy()
    expect(within(archiveRegion()).queryByRole('alert')).toBeNull()
  })

  it('错误:出失败原因与重试,点击只重取档案', () => {
    const retry = serveProfile(
      toError<MerchantProfile>(new ApiError('档案服务暂时不可用', { kind: 'network' })),
    )
    renderPage()

    expect(archiveRegion().dataset.state).toBe('error')
    expect(within(archiveRegion()).getByRole('alert')).toBeTruthy()
    expect(within(archiveRegion()).getByText('档案服务暂时不可用')).toBeTruthy()
    fireEvent.click(within(archiveRegion()).getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('无权限:出「无权限」说明,不落错误态、不给重试', () => {
    serveProfile(toForbidden<MerchantProfile>('当前账号无权维护该商户档案'))
    renderPage()

    expect(archiveRegion().dataset.state).toBe('forbidden')
    expect(within(archiveRegion()).getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(within(archiveRegion()).getByText('当前账号无权维护该商户档案')).toBeTruthy()
    expect(within(archiveRegion()).queryByRole('alert')).toBeNull()
    expect(within(archiveRegion()).queryByRole('button', { name: '重试' })).toBeNull()
  })
})

describe('价目表区四态', () => {
  it('加载:价目表出自己的骨架,档案区仍可读', () => {
    servePriceList(toLoading<PriceListDetail>())
    renderPage()

    expect(priceRegion().dataset.state).toBe('loading')
    expect(
      within(priceRegion()).getByTestId('manage-profile-price-list-skeleton'),
    ).toBeTruthy()
    expect(archiveRegion().dataset.state).toBe('success')
  })

  it('空:原位显示「暂无价目表」', () => {
    servePriceList(toEmpty<PriceListDetail>())
    renderPage()

    expect(priceRegion().dataset.state).toBe('empty')
    expect(within(priceRegion()).getByText('暂无价目表')).toBeTruthy()
  })

  it('错误:出失败原因与重试,点击只重取价目表', () => {
    const retry = servePriceList(
      toError<PriceListDetail>(new ApiError('价目表服务暂时不可用', { kind: 'timeout' })),
    )
    renderPage()

    expect(priceRegion().dataset.state).toBe('error')
    expect(within(priceRegion()).getByText('价目表服务暂时不可用')).toBeTruthy()
    fireEvent.click(within(priceRegion()).getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('无权限:出「无权限」说明,档案区不受影响', () => {
    servePriceList(toForbidden<PriceListDetail>('当前账号无权维护该商户价目表'))
    renderPage()

    expect(priceRegion().dataset.state).toBe('forbidden')
    expect(within(priceRegion()).getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(archiveRegion().dataset.state).toBe('success')
  })
})

describe('未改动不提交(spec Scenario:未改动不提交)', () => {
  it('未改动任何字段就点保存:两个写函数都不被调用', () => {
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
    expect(saveMerchantProfile).not.toHaveBeenCalled()
    expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
      '未做任何修改',
    )

    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))
    expect(savePriceList).not.toHaveBeenCalled()
    expect(screen.getByTestId('manage-profile-price-feedback').textContent).toContain(
      '未做任何修改',
    )
  })

  it('改了又改回原值:仍视为未改动,不调写函数', () => {
    renderPage()

    const scope = screen.getByLabelText('经营范围')
    fireEvent.change(scope, { target: { value: '零售' } })
    fireEvent.change(scope, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
    expect(saveMerchantProfile).not.toHaveBeenCalled()

    const price = screen.getByLabelText('第 1 行价格')
    fireEvent.change(price, { target: { value: '16' } })
    fireEvent.change(price, { target: { value: '15.50' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))
    expect(savePriceList).not.toHaveBeenCalled()
  })
})

describe('价目表生效范围提示(任务 2.2)', () => {
  it('保存前就展示「将反映到一店一档公示页」,且此时没有任何写请求', () => {
    renderPage()

    const notice = screen.getByTestId('price-list-scope-notice')
    expect(notice.textContent).toContain('将反映到一店一档公示页')
    expect(notice.textContent).toContain('保存前')
    expect(savePriceList).not.toHaveBeenCalled()
  })

  it('保存成功后给出版本与更新时间,并再次说明已反映到公示页', async () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('第 1 行价格'), { target: { value: '16' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    await waitFor(() => expect(savePriceList).toHaveBeenCalledTimes(1))

    const feedback = screen.getByTestId('manage-profile-price-feedback')
    expect(feedback.textContent).toContain('价目表已保存')
    expect(feedback.textContent).toContain('版本 5')
    expect(feedback.textContent).toContain('更新时间')
    expect(feedback.textContent).toContain('改动已反映到一店一档公示页')
    expect(screen.getByTestId('price-list-current-version').textContent).toBe('当前版本：5')
  })
})

describe('保存经意图层(任务 2.1)', () => {
  it('保存档案:只提交改动字段,写函数收到非空且带 cred.profile 前缀的 intentKey', async () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('经营范围'), {
      target: { value: '餐饮服务；食品销售' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))

    await waitFor(() => expect(saveMerchantProfile).toHaveBeenCalledTimes(1))

    const call = vi.mocked(saveMerchantProfile).mock.calls[0]
    expect(call?.[0]).toBe(MERCHANT_ID)
    expect(call?.[1]).toEqual({ scope: '餐饮服务；食品销售' })
    // 非空 + 场景前缀:端点函数会把它原样落成 Idempotency-Key
    expect(call?.[2]).toMatch(/^cred\.profile:[0-9a-f-]{36}$/)

    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
        '档案已保存',
      ),
    )
    expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain('更新时间')
  })

  it('保存价目表:完整 items + 乐观锁版本,写函数收到非空且带 cred.price 前缀的 intentKey', async () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('第 1 行价格'), { target: { value: '16' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    await waitFor(() => expect(savePriceList).toHaveBeenCalledTimes(1))

    const call = vi.mocked(savePriceList).mock.calls[0]
    expect(call?.[0]).toBe(MERCHANT_ID)
    expect(call?.[1]).toEqual({
      version: 4,
      items: [
        { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '16' },
        { name: '复合肥', price: '120' },
      ],
    })
    expect(call?.[2]).toMatch(/^cred\.price:[0-9a-f-]{36}$/)
  })

  it('同一表单会话内双击保存复用同一把意图键(服务端按同键回放,不产生第二笔)', async () => {
    const pending = deferred<MerchantProfileUpdateResult>()
    vi.mocked(saveMerchantProfile).mockReturnValue(pending.promise)

    renderPage()
    fireEvent.change(screen.getByLabelText('经营范围'), { target: { value: '零售' } })

    const form = screen.getByRole('form', { name: '商户档案维护表单' })
    fireEvent.submit(form)
    fireEvent.submit(form)

    await waitFor(() => expect(saveMerchantProfile).toHaveBeenCalledTimes(2))
    const keys = vi.mocked(saveMerchantProfile).mock.calls.map((call) => call[2])
    expect(keys[0]).toMatch(/^cred\.profile:/)
    expect(keys[1]).toBe(keys[0])

    pending.resolve(SAVED_PROFILE)
    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
        '档案已保存',
      ),
    )
  })

  it('档案保存成功后 baseline 已回写:再点保存仍只调用 1 次,并提示无需保存', async () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('经营范围'), { target: { value: '零售' } })
    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
    await waitFor(() => expect(saveMerchantProfile).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
        '档案已保存',
      ),
    )

    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
        '未做任何修改',
      ),
    )
    expect(saveMerchantProfile).toHaveBeenCalledTimes(1)
  })

  it('价目表保存成功后 baseline 已回写:再点保存仍只调用 1 次,并提示无需保存', async () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('第 1 行价格'), { target: { value: '16' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))
    await waitFor(() => expect(savePriceList).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-price-feedback').textContent).toContain(
        '价目表已保存',
      ),
    )

    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))
    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-price-feedback').textContent).toContain(
        '未做任何修改',
      ),
    )
    expect(savePriceList).toHaveBeenCalledTimes(1)
  })

  it('明确失败:展示服务端原因,按钮恢复可用;未知结果:锁定提交并给确认入口', async () => {
    vi.mocked(saveMerchantProfile).mockRejectedValueOnce(
      new ApiError('商户尚未入驻，无法维护档案', { kind: 'business', code: 3005 }),
    )
    renderPage()

    fireEvent.change(screen.getByLabelText('经营范围'), { target: { value: '零售' } })
    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))

    await waitFor(() =>
      expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
        '商户尚未入驻',
      ),
    )
    const saveArchiveButton = () =>
      screen.getByRole('button', { name: '保存档案' }) as HTMLButtonElement
    expect(saveArchiveButton().disabled).toBe(false)

    // 网络类结果按 unknown 处理:锁定提交,给「确认记录中没有」的确认入口
    vi.mocked(saveMerchantProfile).mockRejectedValueOnce(
      new ApiError('网络中断', { kind: 'network' }),
    )
    fireEvent.change(screen.getByLabelText('经营范围'), { target: { value: '零售批发' } })
    fireEvent.click(screen.getByRole('button', { name: '保存档案' }))

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '确认记录中没有，继续提交' })).toBeTruthy(),
    )
    expect(screen.getByTestId('manage-profile-archive-feedback').textContent).toContain(
      '结果尚未确定',
    )
    expect(saveArchiveButton().disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '确认记录中没有，继续提交' }))
    expect(saveArchiveButton().disabled).toBe(false)
  }, 20_000)
})

describe('价目表行编辑与校验(任务 2.1)', () => {
  it('新增条目后保存:新行按契约字段进入请求体', async () => {
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '新增条目' }))
    fireEvent.change(screen.getByLabelText('第 3 行名称'), { target: { value: '有机肥' } })
    fireEvent.change(screen.getByLabelText('第 3 行价格'), { target: { value: '88' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    await waitFor(() => expect(savePriceList).toHaveBeenCalledTimes(1))
    const body = vi.mocked(savePriceList).mock.calls[0]?.[1]
    expect(body?.items).toHaveLength(3)
    expect(body?.items[2]).toEqual({ name: '有机肥', price: '88' })
  })

  it('删除条目后保存:请求体不再包含被删行', async () => {
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: '删除第 1 行' }))
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    await waitFor(() => expect(savePriceList).toHaveBeenCalledTimes(1))
    expect(vi.mocked(savePriceList).mock.calls[0]?.[1].items).toEqual([
      { name: '复合肥', price: '120' },
    ])
  })

  it('名称必填:校验失败时不调写函数,给出带行号的错误', () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('第 1 行名称'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    expect(savePriceList).not.toHaveBeenCalled()
    expect(screen.getByTestId('manage-profile-price-feedback').getAttribute('role')).toBe('alert')
    expect(screen.getByTestId('manage-profile-price-feedback').textContent).toContain(
      '第 1 行：名称不能为空',
    )
  })

  it('价格必须是有效数字:非法输入不提交', () => {
    renderPage()

    fireEvent.change(screen.getByLabelText('第 2 行价格'), { target: { value: '免费' } })
    fireEvent.click(screen.getByRole('button', { name: '保存价目表' }))

    expect(savePriceList).not.toHaveBeenCalled()
    expect(screen.getByTestId('manage-profile-price-feedback').textContent).toContain(
      '第 2 行：价格必须是有效数字',
    )
  })
})
