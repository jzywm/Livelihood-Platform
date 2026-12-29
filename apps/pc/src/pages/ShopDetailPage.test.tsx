/**
 * S-02 一店一档页面用例(openspec 变更 add-shop-detail-page · 任务 1.3 / 3.2 / 3.3 / 4.1;
 * 以及 trim-pc-to-delivered-scope 任务 1.8 —— 店铺动态区整卡下线)。
 *
 * 覆盖:
 * - 1.3 页面壳:唯一 `h1`「一店一档」、面包屑只由 `PageContainer` 一处提供、父级「找好店」
 *   可点击返回 `/shops`、页面根不是 `<main>`;
 * - 1.8 动态区下线:开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 关闭时不渲染 `ShopPosts`(标题、容器、
 *   四态分区全无),且**不发起请求**——取数 hook 未被调用、已删除的 `GET /civic/posts`
 *   (`civic.listPosts`)零调用;并用直挂 `ShopPosts` + 真实取数 hook 的正控证明 spy 有效、
 *   恢复路径仍可用(组件与取数层都没被删);
 * - 3.2 不存在态:`3006` / 404 呈现「商户不存在或已下架」+「返回找好店」,不渲染骨架、空态、
 *   通用错误、主体头、档案分区、投诉入口与动态区;401 / 403 / 5xx 不被吞成不存在态;
 *   请求成功但档案为空与不存在态明确区分;
 * - 3.3 投诉动作:`PC_CONSUMER_OFFSCOPE_ENTRIES` 关闭(出厂口径)时成功态也不渲染入口;
 *   开关打开时链接指向 `/complaints/new?merchantId=<id>`,点击进入投诉页且 id 一致,
 *   特殊字符 id 经 `encodeURIComponent` 编码(fix-shop-detail-complaint-entry 起两条路径都锁);
 * - 4.1 档案区四态:失败 / 加载 / 无权限各自表达,任一态都不连带出动态区
 *   (原「两个数据区互不阻塞」的对象已随 1.8 下线,动态区自身的四态仍由 ShopPosts.test.tsx 覆盖)。
 *
 * 取数替身:替换两个取数 hook(`data/merchant` 的 `useMerchantDetail`、`data/posts` 的
 * `useShopPosts`),并替换 `@minsheng/api-client` 的 `civic.listPosts`——后者只为 1.8 的正反证据
 * 存在(关闭态零调用 / 直挂组件时必被调用),其余导出保持真实实现。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ApiError, civic, toError, toForbidden, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import { createQueryClient } from '../query'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
import type { MerchantDetail } from '../features/shop-detail/data/merchant'
import { useMerchantDetail } from '../features/shop-detail/data/merchant'
import { SHOP_POSTS_PAGE_SIZE } from '../features/shop-detail/data/posts'
import type { MerchantPostItem } from '../features/shop-detail/data/posts'
import { useShopPosts } from '../features/shop-detail/data/posts'
import { ShopPosts } from '../features/shop-detail/ShopPosts'
import { ShopDetailPage } from './ShopDetailPage'

/**
 * 消费端总开关(`PC_CONSUMER_OFFSCOPE_ENTRIES`)的可变替身 —— fix-shop-detail-complaint-entry。
 *
 * 开关是模块级常量、出厂值恒为 `false`;要同时锁住「关闭态不渲染投诉入口」与「开启态入口仍
 * 可用且编码不变」两条路径,就把常量换成一个可改的 getter:页面每次渲染都会重新读它。
 * 默认 `false` 与出厂值一致,任何用例忘了复位也不会把「关闭态」测成「开启态」。
 */
const offScopeSwitch = vi.hoisted(() => ({ enabled: false }))

vi.mock('../features/home/offScopeEntries', () => ({
  get PC_CONSUMER_OFFSCOPE_ENTRIES(): boolean {
    return offScopeSwitch.enabled
  },
}))

// 只替换取数 hook:页面级用例不触网、不依赖网关;类型导入在编译期被擦除,不受影响
vi.mock('../features/shop-detail/data/merchant', () => ({
  useMerchantDetail: vi.fn(),
}))

vi.mock('../features/shop-detail/data/posts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/shop-detail/data/posts')>()
  return { ...actual, useShopPosts: vi.fn() }
})

// 只替换 civic 命名空间下的动态流端点(tasks 1.8):其余导出(ApiError / toSuccess …)保持真实,
// 断言落在「端点函数是否被调用」而不是 URL 字符串上
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return { ...actual, civic: { ...actual.civic, listPosts: vi.fn() } }
})

/** 被替身的动态流端点函数:1.8 的「未调用 / 恢复后调用」两侧证据都落在它上面 */
const listPosts = vi.mocked(civic.listPosts)

const MERCHANT_ID = 'm_1'

/** 契约形状的完整档案(CRED-04 `MerchantDetail`);用例按需覆盖字段 */
const DETAIL: MerchantDetail = {
  archive: {
    merchantId: MERCHANT_ID,
    name: '张*饭馆',
    category: '餐饮',
    license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
    punishments: ['2026-01-02 未按规定明码标价（罚款 500 元）'],
    // 抽检为空:验证单分区空态在原位显示「暂无」,其余分区不动
    inspections: [],
    complaintRate: 0.01,
    reviewRate: 0.95,
    creditScore: 90,
  },
  priceList: {
    items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
    version: 4,
    updatedAt: '2026-01-15T10:30:00Z',
  },
  commitment: { status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' },
  ageGate: { restricted: true, updatedAt: '2026-01-15T10:30:00Z' },
}

/** 一条已发布动态(CIVIC-20 `MerchantPostItem`) */
const POST: MerchantPostItem = {
  postId: 'mpost_20260115001',
  merchantId: MERCHANT_ID,
  merchantName: '张*饭馆',
  type: 'TEXT',
  content: '今日营业至 20:00，农技咨询照常',
  mediaKeys: ['civic/post/2026/01/15/p001.jpg'],
  status: 'PUBLISHED',
  createdAt: '2026-01-15T00:30:00Z',
}

/** 六分区的键:顺序即 ArchiveSections 的渲染顺序 */
const SECTION_KEYS = [
  'licenses',
  'penalties',
  'inspections',
  'complaintRate',
  'positiveRate',
  'creditScore',
] as const

/** 让 `useMerchantDetail` 返回指定四态;返回本次的重试函数供点击断言 */
function serveArchive(
  state: RequestState<MerchantDetail>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> {
  vi.mocked(useMerchantDetail).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 让 `useShopPosts` 返回指定四态;动态区已下线(tasks 1.8),替身只用于「页面绝不挂载它」的断言 */
function servePosts(
  state: RequestState<MerchantPostItem[]>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> {
  vi.mocked(useShopPosts).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 地址栏探针:验证面包屑点击回到列表、投诉点击进入投诉页 */
function LocationProbe() {
  const location = useLocation()
  return (
    <>
      <output data-testid="location-pathname">{location.pathname}</output>
      <output data-testid="location-search">{location.search}</output>
    </>
  )
}

/**
 * 渲染被测页面:路由 `/shops/:id`(与仓库登记一致),另备列表页与投诉页落点。
 * 外层给一个独立查询客户端(tasks 1.8 的「未调用」证据要用真实取数 hook:一旦页面回归挂载
 * 动态区就会真的走到查询层并调用 `civic.listPosts`,而不是先抛「没有 QueryClient」)。
 */
function renderPage(initialEntry = `/shops/${MERCHANT_ID}`) {
  return render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/shops/:id" element={<ShopDetailPage />} />
          <Route
            path="/shops"
            element={
              <>
                <h2>找好店列表占位</h2>
                <LocationProbe />
              </>
            }
          />
          <Route
            path="/complaints/new"
            element={
              <>
                <h2>投诉页占位</h2>
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/**
 * 档案区容器:用可访问名称取(区域名稳定,不随 testId 调整而变)。
 * 档案卡(`ArchiveSections` 内的 `ArchiveCard`)的 testId 是 `shop-archive-card`,与页面容器的
 * `shop-archive` 已区分开;这里仍用区域名,顺带断言容器确实以「店铺档案」为可访问名称。
 */
const archiveRegion = (): HTMLElement => screen.getByRole('region', { name: '店铺档案' })

beforeEach(() => {
  vi.mocked(useMerchantDetail).mockReset()
  vi.mocked(useShopPosts).mockReset()
  listPosts.mockReset()
  // 出厂口径:开关关闭(非 PC 承载入口下线);只有显式声明「开启态」的用例才临时打开
  offScopeSwitch.enabled = false
  serveArchive(toSuccess(DETAIL))
  // 动态区已下线:替身仍备成功态,若页面回归挂载,断言会以「动态区出现 / 端点被调用」红,
  // 而不是以「hook 返回 undefined 崩掉」红——失败信息更贴近真实原因
  servePosts(toSuccess([POST]))
})

afterEach(() => {
  cleanup()
})

describe('页面壳与面包屑(tasks 1.3)', () => {
  it('渲染后唯一 h1 为「一店一档」,商户名是 h2 不抢一级标题', () => {
    renderPage()

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('一店一档')

    // 商户名取契约名称,层级固定为 h2(裁决 R2:标题层级不随商户名变化)
    const name = screen.getByTestId('shop-header-name')
    expect(name.tagName).toBe('H2')
    expect(name.textContent).toBe('张*饭馆')
  })

  it('面包屑只有一处,父级「找好店」可点击返回 /shops', () => {
    renderPage()

    // design D1:面包屑只由 PageContainer 渲染一处,页面不再手写第二处
    const navs = screen.getAllByRole('navigation', { name: '面包屑' })
    expect(navs).toHaveLength(1)

    const crumb = screen.getByTestId('shop-detail-page-container-breadcrumb')
    expect(crumb.querySelectorAll('li')).toHaveLength(2)
    expect(within(crumb).getByText('找好店')).toBeTruthy()
    // 当前项是 aria-current=page 的文本,不是链接也不是第二个标题
    const current = within(crumb).getByText('一店一档')
    expect(current.getAttribute('aria-current')).toBe('page')

    // 父级可点击:PageContainer 的面包屑父级是回调按钮(容器只提供 onNavigate,不给 href),
    // 点击即导航到列表页——「返回 /shops」的硬证据
    fireEvent.click(within(crumb).getByRole('button', { name: '找好店' }))
    expect(screen.getByTestId('location-pathname').textContent).toBe('/shops')
  })

  it('页面根不是 <main>(主地标由 RootLayout 唯一提供)', () => {
    const { container } = renderPage()

    expect(container.querySelector('main')).toBeNull()
    expect(screen.getByTestId('shop-detail-page').tagName).toBe('DIV')
  })
})

describe('档案成功态(tasks 1.3 / 3.3)', () => {
  it('主体头、六分区、价目表与承诺都按契约呈现', () => {
    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('success')
    // 区域标签与结构标识各有其名(4.1:两个区域不共用 label / testId)
    expect(archive.getAttribute('aria-label')).toBe('店铺档案')

    // 主体头:名称 + 品类 + 信用分(承诺 / 禁购标识按 D4 只在有值时出现)
    expect(screen.getByTestId('shop-header-name').textContent).toBe('张*饭馆')
    expect(screen.getByTestId('shop-header-category').textContent).toBe('餐饮')
    expect(screen.getByTestId('shop-header-commitment').textContent).toBe('未成年人禁入承诺')
    expect(screen.getByTestId('shop-header-age-gate').textContent).toBe('禁未成年')

    // 六分区同屏且顺序固定;抽检为空时该分区原位「暂无」,其余分区键一个不少
    const sections = archive.querySelectorAll('[data-section]')
    expect([...sections].map((section) => section.getAttribute('data-section'))).toEqual([
      ...SECTION_KEYS,
    ])
    expect(sections[2]?.querySelector('[data-empty]')?.textContent).toBe('暂无')

    // 价目表:条目金额统一经 formatMoney(15.5 → 15.50),版本随表头呈现
    expect(screen.getByTestId('price-list-table')).toBeTruthy()
    expect(screen.getByText('15.50')).toBeTruthy()
    // 回归锁:期望值写死为「版本：4」而非从实现常量抄——版本号取自夹具 priceList.version=4,
    // 格式「版本：{n}」是 2.3 已验收的价目表口径,格式一变这里就红
    expect(screen.getByTestId('price-list-version').textContent).toBe('版本：4')

    // 承诺与禁购:不仅存在,文案就是 4.2 文档 §2 / design D4 的口径(不是空壳节点)
    const commitment = screen.getByTestId('shop-detail-commitment')
    expect(commitment.textContent).toContain('已标注未成年人禁入承诺')
    expect(commitment.textContent).toContain('最后更新')
    const ageGate = screen.getByTestId('shop-detail-age-gate')
    expect(ageGate.textContent).toContain('该商户已被标记为禁未成年')

    // 不造假入口(design Non-Goals / D7):契约没有排队、溯源、本人编辑,页面不出现任何入口
    expect(screen.queryByText(/排队|溯源|编辑档案|预约|扫码验真/)).toBeNull()

    // 动态区整卡下线(tasks 1.8 / ADR §3.2):成功态只剩档案区一个数据区,
    // 容器、区域名与组件自带的 h3「店铺动态」一起消失,页面不留空标题或空分区
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
    expect(screen.queryByTestId('shop-posts')).toBeNull()
    expect(screen.queryByRole('region', { name: '店铺动态' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '店铺动态' })).toBeNull()

    // 投诉入口属「非 PC 承载入口」,出厂关闭:成功态也不渲染
    // (S-09 未进 PC 交付面,渲染出来就是一条直达 404 的可见 CTA)
    expect(screen.queryByTestId('shop-complaint-link')).toBeNull()
  })

  it('点击「我要投诉」进入 /complaints/new 且携带当前 merchantId', () => {
    offScopeSwitch.enabled = true
    renderPage()

    fireEvent.click(screen.getByRole('link', { name: '我要投诉' }))

    expect(screen.getByTestId('location-pathname').textContent).toBe('/complaints/new')
    const search = new URLSearchParams(screen.getByTestId('location-search').textContent ?? '')
    expect(search.get('merchantId')).toBe(MERCHANT_ID)
  })

  it('特殊字符 id 被 encodeURIComponent 正确编码', () => {
    // 路由参数按百分号形式进入(等价于用户直接打开该地址),页面拿到解码后的 id
    offScopeSwitch.enabled = true
    renderPage('/shops/m%201%2Fx')

    expect(useMerchantDetail).toHaveBeenCalledWith('m 1/x')
    const complaint = screen.getByRole('link', { name: '我要投诉' })
    expect(complaint.getAttribute('href')).toBe('/complaints/new?merchantId=m%201%2Fx')
  })

  it.each(['__proto__', 'constructor', 'm'.repeat(200)])(
    '异常 id「%s」不崩,投诉链接仍按 encodeURIComponent 生成',
    (abnormalId) => {
      // 边界:原型链上的名字与超长 id 都是路由参数的真实取值面,页面不应因此崩溃或改变编码口径
      offScopeSwitch.enabled = true
      renderPage(`/shops/${encodeURIComponent(abnormalId)}`)

      expect(useMerchantDetail).toHaveBeenCalledWith(abnormalId)
      expect(screen.getByTestId('shop-header-name').textContent).toBe('张*饭馆')
      expect(screen.getByRole('link', { name: '我要投诉' }).getAttribute('href')).toBe(
        `/complaints/new?merchantId=${encodeURIComponent(abnormalId)}`,
      )
    },
  )
})

describe('非 PC 承载入口:投诉(fix-shop-detail-complaint-entry)', () => {
  it('关闭态:成功态也不渲染「我要投诉」入口——S-09 未进交付面,不能让可见 CTA 直达 404', () => {
    // 出厂口径(offScopeSwitch 默认 false,与真实常量一致):入口不出现,
    // 但档案本身照常成功,页面不因少一个入口掉进错误 / 空态
    renderPage()

    expect(archiveRegion().dataset.state).toBe('success')
    expect(screen.queryByTestId('shop-detail-actions')).toBeNull()
    expect(screen.queryByTestId('shop-complaint-link')).toBeNull()
    expect(screen.queryByRole('link', { name: '我要投诉' })).toBeNull()
    // 同一成功态的其余内容不受影响
    expect(screen.getByTestId('shop-header-name').textContent).toBe('张*饭馆')
    expect(screen.getByTestId('price-list-table')).toBeTruthy()
  })

  it('真实模块的开关仍为 false(替身不影响出厂值)', async () => {
    // 防「为了过测试把常量翻成 true」:真实模块与页面共用同一个出厂值
    const real = await vi.importActual<typeof import('../features/home/offScopeEntries')>(
      '../features/home/offScopeEntries',
    )
    expect(real.PC_CONSUMER_OFFSCOPE_ENTRIES).toBe(false)
  })
})

describe('不存在态 3006 / 404(tasks 3.2)', () => {
  it('3006:呈现「商户不存在或已下架」与「返回找好店」,不渲染骨架、主体头、投诉与动态区', () => {
    serveArchive(toError(new ApiError('商户不存在或已下架', { kind: 'business', code: 3006 })))
    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('error')
    // 不存在是错误态上派生的独立表达(容器标记),不是新增的第四种请求状态
    expect(archive.dataset.notFound).toBe('true')
    expect(within(archive).getByRole('heading', { level: 3 }).textContent).toBe(
      '商户不存在或已下架',
    )

    // 说明取 4.2 文档 §4 的口径,不与标题同句重复:标题只出现一次(说明不是把标题再说一遍)
    expect(
      within(archive).getByText('该商户可能已下架，或链接地址有误；请返回找好店重新选择。'),
    ).toBeTruthy()
    expect(within(archive).getAllByText('商户不存在或已下架')).toHaveLength(1)

    // 出路:返回找好店(指向 `/shops`)
    expect(within(archive).getByRole('link', { name: '返回找好店' }).getAttribute('href')).toBe(
      '/shops',
    )

    // 不落骨架、不落空态、不落通用错误态、不给重试(重试改变不了「不存在」)
    expect(within(archive).queryByTestId('shop-archive-skeleton')).toBeNull()
    expect(within(archive).queryByText('该区域暂无数据')).toBeNull()
    expect(within(archive).queryByRole('alert')).toBeNull()
    expect(within(archive).queryByRole('button', { name: '重试' })).toBeNull()

    // 不存在态整页替换:主体头、档案分区、价目表、承诺明细、投诉入口、动态区一律不渲染
    expect(screen.queryByTestId('shop-header')).toBeNull()
    expect(document.querySelector('[data-section]')).toBeNull()
    expect(screen.queryByTestId('shop-archive-punishments')).toBeNull()
    expect(screen.queryByTestId('price-list-table')).toBeNull()
    expect(screen.queryByTestId('price-list-empty')).toBeNull()
    expect(screen.queryByTestId('shop-detail-commitment')).toBeNull()
    expect(screen.queryByRole('link', { name: '我要投诉' })).toBeNull()
    expect(screen.queryByText('店铺动态')).toBeNull()
    expect(screen.queryByTestId('shop-posts')).toBeNull()
  })

  it('404 与 3006 同口径进入不存在态', () => {
    serveArchive(toError(new ApiError('资源不存在', { kind: 'http', status: 404 })))
    renderPage()

    expect(archiveRegion().dataset.notFound).toBe('true')
    expect(screen.getByText('商户不存在或已下架')).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回找好店' }).getAttribute('href')).toBe('/shops')
  })

  it.each([
    { kind: 'http', status: 500, message: '服务暂时不可用' },
    { kind: 'unauthenticated', status: 401, message: '未登录或 Token 失效' },
  ] as const)('$status 不被吞成不存在态:仍走错误态并给重试', ({ kind, status, message }) => {
    serveArchive(toError(new ApiError(message, { kind, status })))
    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('error')
    expect(archive.hasAttribute('data-not-found')).toBe(false)
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()
    expect(within(archive).getByRole('alert')).toBeTruthy()
    expect(within(archive).getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('请求成功但档案为空:不是不存在态,也不出骨架(与「档案为空」区分)', () => {
    serveArchive(toSuccess({}))
    renderPage()

    const archive = archiveRegion()
    // 空档案是成功态:不落不存在说明、不显示骨架;动态区已下线(tasks 1.8),不因档案为空出现
    expect(archive.dataset.state).toBe('success')
    expect(archive.hasAttribute('data-not-found')).toBe(false)
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()
    expect(within(archive).queryByTestId('shop-archive-skeleton')).toBeNull()
    // 没有价目表时原位「暂无公示」,不塌陷成空白
    expect(within(archive).getByTestId('price-list-empty').textContent).toBe('暂无公示')
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)
  })

  it('archive 为 null 时不崩:与「缺失」同待遇,不渲染六分区(不把 null 传给档案卡)', () => {
    // 契约标的是可选字段,但服务端把缺失对象写成 null 是常见形态:
    // 页面必须按 `== null` 兜住,否则 `ArchiveSections` 解引用 `archive.name` 会抛错白屏
    serveArchive(toSuccess({ ...DETAIL, archive: null } as unknown as MerchantDetail))
    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('success')
    expect(archive.hasAttribute('data-not-found')).toBe(false)
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()
    expect(within(archive).queryByTestId('shop-header')).toBeNull()
    expect(archive.querySelector('[data-section]')).toBeNull()
    expect(archive.querySelector('[data-testid="shop-archive-card"]')).toBeNull()
    // 同一次成功的其余数据照常呈现:价目表、承诺明细都还在
    expect(within(archive).getByTestId('price-list-table')).toBeTruthy()
    expect(within(archive).getByTestId('shop-detail-commitment')).toBeTruthy()
    // 动态区已整卡下线:archive 缺失也不会带出动态条目
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)
  })
})

describe('档案区四态(tasks 4.1)与动态区退出(tasks 1.8)', () => {
  it('档案失败:本区出错误与重试,动态区不出现也不取数', () => {
    const retry = serveArchive(toError(new ApiError('商户档案服务暂时不可用', { kind: 'network' })))
    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('error')
    // 回归锁:标题写死为 4.2 文档 §2 的口径「商户档案加载失败」,不从实现常量抄
    expect(within(archive).getByRole('heading', { level: 3 }).textContent).toBe('商户档案加载失败')
    expect(within(archive).getByText('商户档案服务暂时不可用')).toBeTruthy()

    // 重试是本区自己的动作
    fireEvent.click(within(archive).getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)

    // 档案失败不冒充不存在 / 无权限
    expect(archive.hasAttribute('data-not-found')).toBe(false)
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()
    expect(within(archive).queryByRole('heading', { name: '无权限' })).toBeNull()

    // 动态区已整卡下线(tasks 1.8):档案成功或失败都不带出它,也不触发取数
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
    expect(screen.queryByTestId('shop-posts')).toBeNull()
    expect(useShopPosts).not.toHaveBeenCalled()
  })

  it('动态取数替身给错误态:档案成功照常,动态区不出现、不调用 hook', () => {
    serveArchive(toSuccess(DETAIL))
    servePosts(toError(new ApiError('店铺动态服务暂时不可用', { kind: 'timeout' })))

    renderPage()

    // 档案照常可读:主体头与档案分区都在
    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('success')
    expect(screen.getByTestId('shop-header-name').textContent).toBe('张*饭馆')
    expect(within(archive).queryByRole('alert')).toBeNull()

    // 动态区已下线:取数替身给什么状态都不进页面,页面上也没有它的错误与重试
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
    expect(screen.queryByText('店铺动态服务暂时不可用')).toBeNull()
    expect(useShopPosts).not.toHaveBeenCalled()
  })

  it('档案加载:骨架里不含动态区,动态取数不启动', () => {
    serveArchive(toLoading())

    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('loading')
    // 加载态是骨架,不是主体头或空态文案;区域标签常驻,容器不换
    expect(within(archive).getByTestId('shop-archive-skeleton')).toBeTruthy()
    // 骨架与最终结构同构:骨架卡片数 = 成功态的六分区数
    expect(archive.querySelectorAll('[data-skeleton-card]')).toHaveLength(SECTION_KEYS.length)
    expect(within(archive).queryByTestId('shop-header')).toBeNull()
    expect(within(archive).queryByText('该区域暂无数据')).toBeNull()

    // 动态区不随档案加载出现,也不发请求
    expect(screen.queryByTestId('shop-posts')).toBeNull()
    expect(screen.queryByRole('heading', { name: '店铺动态' })).toBeNull()
    expect(useShopPosts).not.toHaveBeenCalled()
  })

  it('403 只在无权限态出现:档案区给无权限与返回找好店,不出错误态文案', () => {
    serveArchive(toForbidden('当前账号无权查看该商户档案'))

    renderPage()

    const archive = archiveRegion()
    expect(archive.dataset.state).toBe('forbidden')
    expect(within(archive).getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(within(archive).getByText('当前账号无权查看该商户档案')).toBeTruthy()
    expect(within(archive).getByRole('link', { name: '返回找好店' }).getAttribute('href')).toBe(
      '/shops',
    )

    // 无权限不落错误态、不给重试、不冒充不存在
    expect(within(archive).queryByRole('alert')).toBeNull()
    expect(within(archive).queryByRole('button', { name: '重试' })).toBeNull()
    expect(archive.hasAttribute('data-not-found')).toBe(false)
    expect(screen.queryByText('商户不存在或已下架')).toBeNull()

    // 动态区同样不出现(下线与档案四态无关)
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
  })
})

/**
 * 店铺动态区整卡下线(openspec/changes/trim-pc-to-delivered-scope tasks 1.8)。
 *
 * 依据:`docs/adr/03-裁剪说明.md` §3.2「`ShopPosts`(商户动态)→ 删」(CIVIC 已裁,
 * `services/civic` 目录与 `GET /civic/posts` 均不存在)、design D2(开关常量 + 条件渲染)、
 * D5(数据区收缩口径)。
 *
 * 验收要证明的不只是「没渲染」,而是「没有发起请求」:
 * - 关闭态:页面不挂载 `ShopPosts` → 真实取数 hook 不执行 → `civic.listPosts` 零调用;
 *   为让这条断言可反驳,用例先把**真实**取数 hook 装回替身,并配一条正控——
 *   同一套 spy 下直挂 `ShopPosts` 会调用 1 次,否则「零调用」就是空断言。
 */
describe('动态区整卡下线(tasks 1.8 · ADR §3.2)', () => {
  /** 取回真实取数 hook:开关关闭时它不应被执行;正控里它必须能跑起来 */
  const importRealPosts = async (): Promise<typeof import('../features/shop-detail/data/posts')> =>
    vi.importActual<typeof import('../features/shop-detail/data/posts')>(
      '../features/shop-detail/data/posts',
    )

  it('开关常量为 false:下线由单点开关控制,改 true 即整组恢复', () => {
    // design D2:不写注释掉的代码,代码仍在类型检查与构建范围内,单点改值即可恢复
    expect(PC_CONSUMER_OFFSCOPE_ENTRIES).toBe(false)
  })

  it('关闭态:动态区不渲染,且 useShopPosts 与 civic.listPosts 都未被调用', async () => {
    // 真实取数链就位:只要页面挂载 ShopPosts,就会真的走到 civic.listPosts
    const realPosts = await importRealPosts()
    vi.mocked(useShopPosts).mockImplementation(realPosts.useShopPosts)

    renderPage()

    // 标题 / 容器 / 四态分区随组件一起消失,页面不留空标题或空分区
    expect(screen.queryByTestId('shop-posts-section')).toBeNull()
    expect(screen.queryByTestId('shop-posts')).toBeNull()
    expect(screen.queryByRole('region', { name: '店铺动态' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '店铺动态' })).toBeNull()

    // 「没有发起请求」的硬证据:取数 hook 未执行,已随 CIVIC 删除的端点函数零调用
    expect(useShopPosts).not.toHaveBeenCalled()
    expect(listPosts).not.toHaveBeenCalled()

    // 真实 queryFn 是异步的(可能延迟到微任务 / 下一宏任务才发起请求),同步断言存在漏网窗口:
    // 先让出一次事件循环再断一次,让「延迟发起」的请求也能被这条负断言捕获。
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(useShopPosts).not.toHaveBeenCalled()
    expect(listPosts).not.toHaveBeenCalled()
  })

  it('恢复路径仍可用:开关打开时直挂 ShopPosts 会请求 civic.listPosts 并渲染条目', async () => {
    // 正控:与上一条同一套 spy / 真实 hook,这里真的挂载组件——端点函数必须被调用
    const realPosts = await importRealPosts()
    vi.mocked(useShopPosts).mockImplementation(realPosts.useShopPosts)
    listPosts.mockResolvedValue({
      list: [POST],
      total: 1,
      page: 1,
      pageSize: SHOP_POSTS_PAGE_SIZE,
    })

    render(
      <QueryClientProvider client={createQueryClient({ retry: 0 })}>
        <MemoryRouter>
          <ShopPosts merchantId={MERCHANT_ID} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(listPosts).toHaveBeenCalledTimes(1))
    // 参数口径沿用取数层:只传契约定义的 merchantId / page / pageSize
    expect(listPosts).toHaveBeenCalledWith({
      merchantId: MERCHANT_ID,
      page: 1,
      pageSize: SHOP_POSTS_PAGE_SIZE,
    })
    // 条目仍按契约渲染:组件与取数层都没被删,开关一开即可恢复
    expect(await screen.findByText(POST.content)).toBeTruthy()
  })
})
