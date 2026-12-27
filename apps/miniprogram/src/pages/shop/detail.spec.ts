/**
 * P-04 一店一档单测(任务 2.4;R9/R11:本机未起后端,「点验不存在的店铺 id」用等价单测覆盖)。
 *
 * 覆盖验收要求的六组:
 * - `3006` 与空数据分流:`404 + 3006` → 专用「店不存在」且不渲染档案字段;`200 + 空 archive`
 *   → empty 态且带引导动作;两者文案与结构互斥;
 * - 缺参专用面板(任务 2.5 / BUG-010):链接未带 `merchantId` 时标题为「缺少店铺编号」、
 *   页面文本不含「店不存在」、不发档案请求,且与「店不存在」面板互斥;
 * - 主信息一次取全:`merchantId` 只触发一次主信息请求(真实请求路径同样断言);
 * - 价目表独立装载:主信息成功、价目表空 / 失败 / 重试时,档案区照常渲染;
 * - 未实名脱敏:按契约 `realNameStatus` / `desensitized` 判定;`desensitized=true` 或
 *   `realNameStatus=UNREALNAMED` 时给出脱敏说明,两标记缺省时原样展示并注明未经判定,
 *   前端 MUST NOT 推断已实名 / 未实名;契约外敏感字段不进入模板;
 * - 参数名:query 只认 `merchantId`,直接用于契约路径(特殊字符经 encodeURIComponent),
 *   缺失或误用 `id` 时落「缺少店铺编号」且不发请求。
 *
 * 取数替身走 `useShopDetail` 的注入点;只有「契约路径」一例用 `installFakeUni` 抓真实 URL,
 * 证明端点函数拼出的路径与参数编码正确,而不是只断言 spy。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@minsheng/api-client'

// 页面装配用例:uni 生命周期与登录守卫在单测里不执行,只验证 SFC 可编译、首帧不白屏
vi.mock('@dcloudio/uni-app', () => ({ onLoad: vi.fn(), onShow: vi.fn() }))
vi.mock('../_shell/use-page-guard', () => ({ usePageGuard: vi.fn() }))

import ShopDetailPageView from './detail.vue'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import ShopDetailBody from './detail-body.vue'
import {
  REAL_NAME_STATUS_TEXT,
  SHOP_PRICE_EMPTY_DESCRIPTION,
  SHOP_PRICE_EMPTY_TITLE,
  formatMoney,
  formatRate,
  formatScore,
  isEmptyArchive,
  parseShopQuery,
  toAgeGateText,
  toCommitmentText,
  toMaskingView,
  toPriceVersionText,
} from './detail'
import type { MerchantDetail, PriceListQueryResult } from './detail'
import { useShopDetail } from './use-shop-detail'
import type { ShopDetailPage } from './use-shop-detail'

const MERCHANT_ID = 'm_20260825001'

/** 契约形状的完整档案(CRED-04 `MerchantDetail`);用例按需覆盖字段 */
const DETAIL: MerchantDetail = {
  archive: {
    merchantId: MERCHANT_ID,
    name: '张*饭馆',
    category: '餐饮',
    license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
    punishments: ['2026-01-02 未按规定明码标价（罚款 500 元）'],
    inspections: ['2026-02-01 抽检合格'],
    complaintRate: 0.01,
    reviewRate: 0.95,
    creditScore: 90,
    anomalyTags: ['证照临期'],
  },
  priceList: {
    items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
    version: 4,
    updatedAt: '2026-01-15T10:30:00Z',
  },
  commitment: { status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' },
  ageGate: { restricted: true, updatedAt: '2026-01-15T10:30:00Z' },
}

/** 契约形状的价目表(CRED-04 独立 `/price` 出参 `PriceListQueryResult`) */
const PRICE: PriceListQueryResult = {
  items: [
    { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
    { name: '自采蔬菜', price: '8' },
  ],
  version: 4,
  updatedAt: '2026-01-15T10:30:00Z',
}

/** 造一份 `MerchantDetail`:archive 里可塞任意字段,用来验证模板白名单 */
const detailWithArchive = (archive: Record<string, unknown>): MerchantDetail =>
  ({ archive } as unknown as MerchantDetail)

interface Served {
  readonly page: ShopDetailPage
  readonly fetchDetail: ReturnType<typeof vi.fn<(id: string) => Promise<MerchantDetail>>>
  readonly fetchPrice: ReturnType<typeof vi.fn<(id: string) => Promise<PriceListQueryResult>>>
  readonly goShops: ReturnType<typeof vi.fn<() => void>>
}

/** 装一个注入替身的页面控制器:默认主信息成功、价目表成功 */
const serve = (
  detail: () => Promise<MerchantDetail>,
  price: () => Promise<PriceListQueryResult> = async () => PRICE,
): Served => {
  const fetchDetail = vi.fn<(id: string) => Promise<MerchantDetail>>(detail)
  const fetchPrice = vi.fn<(id: string) => Promise<PriceListQueryResult>>(price)
  const goShops = vi.fn<() => void>()
  const page = useShopDetail({ fetchDetail, fetchPrice, goShops })
  return { page, fetchDetail, fetchPrice, goShops }
}

/** 用当前模型渲染展示层(模型是快照;需要跟随状态时用 setProps 更新) */
const render = (page: ShopDetailPage) =>
  mount(ShopDetailBody, { props: { model: page.model.value } })

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('3006 与空数据分流', () => {
  it('404 + 业务码 3006:呈现专用「店不存在」,不渲染档案字段、不给重试、不请求价目表', async () => {
    const notFound = new ApiError('对象不存在', {
      kind: 'business',
      code: 3006,
      status: 404,
    })
    const { page, fetchPrice } = serve(async () => Promise.reject(notFound))

    await page.load({ merchantId: 'mer_not_exist' })

    expect(page.model.value.mainState).toBe('not-found')
    expect(page.model.value.archive).toBeNull()
    expect(fetchPrice).not.toHaveBeenCalled()

    const wrapper = render(page)
    expect(wrapper.find('[data-state="not-found"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('店不存在')
    expect(wrapper.text()).not.toContain('张*饭馆')
    expect(wrapper.text()).not.toContain('信用分')
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(false)
    // 不存在不可恢复:只提供返回,不提供重试
    expect(wrapper.find('.data-state__retry').exists()).toBe(false)
    expect(wrapper.text()).toContain('返回找好店')
    // 与缺参态互斥:同一时刻只出现「店不存在」,不出现「缺少店铺编号」
    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('缺少店铺编号')
    expect(wrapper.text()).not.toContain('未携带店铺编号')
  })

  it('HTTP 404 无业务码时同样判「店不存在」(契约 NotFound 的两种表达)', async () => {
    const { page } = serve(async () =>
      Promise.reject(new ApiError('请求失败(HTTP 404)', { kind: 'http', status: 404 })),
    )

    await page.load({ merchantId: 'm_missing' })

    expect(page.model.value.mainState).toBe('not-found')
  })

  it('真实传输:HTTP 404 + 信封业务码 3006 经请求层归一后落「店不存在」', async () => {
    installFakeUni(() => ({
      statusCode: 404,
      data: { code: 3006, message: '对象不存在', data: null, traceId: 'trace-404' },
    }))
    const page = useShopDetail({ goShops: () => {} })

    await page.load({ merchantId: 'mer_not_exist' })

    expect(page.model.value.mainState).toBe('not-found')
    expect(render(page).text()).toContain('店不存在')
  })

  it('200 + 空 archive:呈现 empty 态并给「返回找好店」引导动作,与不存在态互斥', async () => {
    const { page, fetchPrice, goShops } = serve(async () => detailWithArchive({}))

    await page.load({ merchantId: MERCHANT_ID })

    expect(page.model.value.mainState).toBe('empty')
    expect(page.model.value.archive).toBeNull()
    expect(fetchPrice).not.toHaveBeenCalled()

    const wrapper = mount(ShopDetailBody, {
      props: { model: page.model.value },
      attrs: { onGoShops: goShops },
    })
    expect(wrapper.find('.data-state__panel--empty').exists()).toBe(true)
    // 空态文案是本页专有的:不出现通用默认「换个筛选条件」,也不与「店不存在 / 缺少店铺编号」混用
    expect(wrapper.find('.data-state__panel--empty .data-state__title').text()).toBe('暂无公示档案')
    expect(wrapper.text()).toContain('该店铺档案暂无公示内容')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    expect(wrapper.text()).not.toContain('店不存在')
    expect(wrapper.text()).not.toContain('缺少店铺编号')
    expect(wrapper.find('[data-state="not-found"]').exists()).toBe(false)
    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(false)

    const action = wrapper.find('.data-state__empty-action')
    expect(action.text()).toContain('返回找好店')
    await action.trigger('click')
    expect(goShops).toHaveBeenCalledTimes(1)
  })
})

describe('主信息一次取全', () => {
  it('merchantId 只触发一次主信息请求,成功后档案与承诺一次渲染', async () => {
    const { page, fetchDetail, fetchPrice } = serve(async () => DETAIL)

    await page.load({ merchantId: MERCHANT_ID })
    // 计算属性重算不得再发请求
    void page.model.value
    void page.model.value

    expect(fetchDetail).toHaveBeenCalledTimes(1)
    expect(fetchDetail).toHaveBeenCalledWith(MERCHANT_ID)
    expect(fetchPrice).toHaveBeenCalledTimes(1)

    const model = page.model.value
    expect(model.mainState).toBe('ready')
    expect(model.archive).toMatchObject({
      name: '张*饭馆',
      category: '餐饮',
      licenseNo: '91130100**********',
      licenseValidTo: '2030-12-31',
      complaintRateText: '1.00%',
      reviewRateText: '95.00%',
      creditScoreText: '90',
      anomalyTags: ['证照临期'],
    })
    expect(model.commitmentText).toBe('未成年人禁入承诺：已签署')
    expect(model.ageGateText).toBe('未成年人禁购标记：已开启')
    expect(model.priceVersionText).toBe('版本 v4 · 更新于 2026-01-15')

    const wrapper = render(page)
    const text = wrapper.text()
    expect(text).toContain('张*饭馆')
    expect(text).toContain('91130100**********')
    expect(text).toContain('2026-01-02 未按规定明码标价（罚款 500 元）')
    expect(text).toContain('2026-02-01 抽检合格')
    expect(text).toContain('未成年人禁入承诺：已签署')
    expect(text).toContain('¥15.50')
    expect(text).toContain('¥8.00')
  })

  it('从 query 取 merchantId 并直接用于契约路径(特殊字符编码,主信息仍只一次)', async () => {
    const fake = installFakeUni((call) => ({
      statusCode: 200,
      data: {
        code: 0,
        message: 'ok',
        data: call.url.endsWith('/price') ? PRICE : DETAIL,
      },
    }))
    const page = useShopDetail({ goShops: () => {} })

    await page.load({ merchantId: 'm 1/x' })

    const detailCalls = fake.calls.filter((call) => call.url === '/cred/merchants/m%201%2Fx')
    expect(detailCalls).toHaveLength(1)
    expect(fake.calls.some((call) => call.url === '/cred/merchants/m%201%2Fx/price')).toBe(true)
    expect(page.model.value.mainState).toBe('ready')
  })
})

describe('价目表独立装载', () => {
  it('主信息成功但价目表失败:档案照常渲染,价目表区单独呈错误态并可重试', async () => {
    const priceError = new ApiError('价目表暂不可用', { kind: 'business', status: 500 })
    const { page } = serve(async () => DETAIL, async () => Promise.reject(priceError))

    await page.load({ merchantId: MERCHANT_ID })

    const model = page.model.value
    expect(model.mainState).toBe('ready')
    expect(model.archive?.name).toBe('张*饭馆')
    expect(model.priceState).toBe('error')
    expect(model.priceErrorMessage).toBe('价目表暂不可用')

    const wrapper = render(page)
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(true)
    expect(wrapper.find('[data-state="price"] .data-state__panel--error').exists()).toBe(true)
    expect(wrapper.text()).toContain('张*饭馆')
    expect(wrapper.text()).toContain('价目表暂不可用')
  })

  it('主信息成功但价目表为空:档案照常渲染,价目表区呈空态并说明「暂未公示」', async () => {
    const { page } = serve(async () => DETAIL, async () => ({
      items: [],
      version: 4,
      updatedAt: '2026-01-15T10:30:00Z',
    }))

    await page.load({ merchantId: MERCHANT_ID })

    expect(page.model.value.mainState).toBe('ready')
    expect(page.model.value.priceState).toBe('empty')

    const wrapper = render(page)
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(true)
    const priceEmpty = wrapper.find('[data-state="price"] .data-state__panel--empty')
    expect(priceEmpty.exists()).toBe(true)
    // design D6:本页没有筛选控件,价目表空态文案由调用方显式传入,
    // 不沿用组件默认的「暂无内容 / 换个筛选条件或稍后再试」
    expect(priceEmpty.find('.data-state__title').text()).toBe(SHOP_PRICE_EMPTY_TITLE)
    expect(priceEmpty.find('.data-state__desc').text()).toContain(SHOP_PRICE_EMPTY_DESCRIPTION)
    expect(priceEmpty.text()).toContain('暂未公示')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    expect(wrapper.text()).not.toContain('暂无内容')
  })

  it('价目表失败后重试只重发价目表请求,成功即替换价目表区', async () => {
    let attempts = 0
    const { page, fetchDetail, fetchPrice } = serve(async () => DETAIL, async () => {
      attempts += 1
      if (attempts === 1) throw new ApiError('价目表暂不可用', { kind: 'business', status: 500 })
      return PRICE
    })

    await page.load({ merchantId: MERCHANT_ID })
    // 价目表区的重试按钮只抛动作,由装配层接回控制器的 retryPrice
    const wrapper = mount(ShopDetailBody, {
      props: { model: page.model.value },
      attrs: { onRetryPrice: () => void page.retryPrice() },
    })

    await wrapper.find('[data-state="price"] .data-state__retry').trigger('click')
    await flushPromises()
    await wrapper.setProps({ model: page.model.value })

    expect(fetchDetail).toHaveBeenCalledTimes(1)
    expect(fetchPrice).toHaveBeenCalledTimes(2)
    expect(page.model.value.priceState).toBe('ready')
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(false)
    expect(wrapper.text()).toContain('¥15.50')
  })
})

describe('价目表顺序守护(任务 7.1:一店一档不做个性化排序)', () => {
  it('乱序桩:价目表条目渲染顺序严格等于服务端返回顺序(不重排、不按价格/名称排序)', async () => {
    // 刻意取一个既不按价格(30 / 8 / 15.5)也不按名称字典序的排列
    const ITEMS: NonNullable<PriceListQueryResult['items']> = [
      { name: '土鸡蛋', spec: '30枚', unit: '盒', price: '30' },
      { name: '自采蔬菜', unit: '斤', price: '8' },
      { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
    ]
    const OUT_OF_ORDER: PriceListQueryResult = {
      items: ITEMS,
      version: 4,
      updatedAt: '2026-01-15T10:30:00Z',
    }
    const { page } = serve(async () => DETAIL, async () => OUT_OF_ORDER)

    await page.load({ merchantId: MERCHANT_ID })

    const wrapper = render(page)
    const names = wrapper
      .findAll('[data-state="price"] .price-item__name')
      .map((node) => node.text())
    expect(names).toEqual(ITEMS.map((item) => item.name))
    expect(names).toEqual(['土鸡蛋', '自采蔬菜', '农药(除草剂)'])
    // 字符串小数价格按两位小数展示,且展示顺序同样等于入参顺序
    const prices = wrapper
      .findAll('[data-state="price"] .price-item__price')
      .map((node) => node.text())
    expect(prices).toEqual(['¥30.00', '¥8.00', '¥15.50'])
    // 界面渲染不改写入参
    expect(ITEMS.map((item) => item.name)).toEqual(['土鸡蛋', '自采蔬菜', '农药(除草剂)'])
  })
})

describe('价目表金额展示(契约 PriceListItem.price 为字符串小数)', () => {
  it('字符串小数与整数补足两位小数', () => {
    expect(formatMoney('15.5')).toBe('¥15.50')
    expect(formatMoney('8')).toBe('¥8.00')
    expect(formatMoney('0')).toBe('¥0.00')
    expect(formatMoney('12.50')).toBe('¥12.50')
    expect(formatMoney('0.1')).toBe('¥0.10')
    expect(formatMoney(' 15.5 ')).toBe('¥15.50')
  })

  it('空串与非数字字符串输出占位符', () => {
    expect(formatMoney('')).toBe('—')
    expect(formatMoney('   ')).toBe('—')
    expect(formatMoney('abc')).toBe('—')
    expect(formatMoney('12.3.4')).toBe('—')
    expect(formatMoney('12abc')).toBe('—')
    expect(formatMoney('0x10')).toBe('—')
  })

  it('字符串 NaN/Infinity、number 非有限值与 null/undefined 输出占位符', () => {
    expect(formatMoney('NaN')).toBe('—')
    expect(formatMoney('Infinity')).toBe('—')
    expect(formatMoney('-Infinity')).toBe('—')
    expect(formatMoney(Number.NaN)).toBe('—')
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe('—')
    expect(formatMoney(null)).toBe('—')
    expect(formatMoney(undefined)).toBe('—')
  })

  it('number 入参保持原行为', () => {
    expect(formatMoney(15.5)).toBe('¥15.50')
    expect(formatMoney(8)).toBe('¥8.00')
    expect(formatMoney(0)).toBe('¥0.00')
  })
})

describe('未实名脱敏:只按契约标记判定', () => {
  it('desensitized=true 渲染脱敏说明(敏感字段仍原样展示服务端值)', async () => {
    const detail: MerchantDetail = {
      ...detailWithArchive({
        merchantId: MERCHANT_ID,
        name: '张*饭馆',
        category: '餐饮',
        creditScore: 90,
        license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
      }),
      realNameStatus: 'REALNAMED',
      desensitized: true,
    }
    const { page } = serve(async () => detail)

    await page.load({ merchantId: MERCHANT_ID })

    const masking = page.model.value.archive?.masking
    expect(masking?.state).toBe('desensitized')
    expect(masking?.desensitized).toBe(true)
    expect(masking?.realNameStatusText).toBe('已实名')

    const wrapper = render(page)
    expect(wrapper.find('[data-field="masking"]').attributes('data-masking-state')).toBe(
      'desensitized',
    )
    const note = wrapper.find('[data-field="masking-note"]')
    expect(note.exists()).toBe(true)
    expect(note.text()).toContain('脱敏')
    expect(note.text()).toContain('已由服务端脱敏')
    // 脱敏由服务端完成:页面不改写字段值、不反推原值
    expect(wrapper.text()).toContain('91130100**********')

    // 未实名同样表明档案为脱敏版(枚举映射写死契约三个取值)
    expect(toMaskingView(detailWithArchive({ realNameStatus: 'UNREALNAMED' })).state).toBe(
      'desensitized',
    )
    expect(REAL_NAME_STATUS_TEXT).toEqual({
      UNREALNAMED: '未实名',
      REALNAMING: '审核中',
      REALNAMED: '已实名',
    })
    expect(
      toMaskingView(detailWithArchive({ realNameStatus: 'REALNAMING' })).state,
    ).toBe('clear')
  })

  it('标记缺省不臆断:原样展示服务端值并注明未经判定', async () => {
    const { page } = serve(async () =>
      detailWithArchive({
        merchantId: MERCHANT_ID,
        name: '张*饭馆',
        category: '餐饮',
        creditScore: 90,
        license: { licenseNo: '91130100**********' },
      }),
    )

    await page.load({ merchantId: MERCHANT_ID })

    const archive = page.model.value.archive
    expect(archive?.masking.state).toBe('unknown')
    expect(archive?.masking.realNameStatusText).toBeNull()
    expect(archive?.masking.desensitized).toBeNull()
    // 字段原样透传,不因缺标记改写或省略
    expect(archive?.name).toBe('张*饭馆')
    expect(archive?.licenseNo).toBe('91130100**********')

    const wrapper = render(page)
    expect(wrapper.find('[data-field="masking"]').attributes('data-masking-state')).toBe('unknown')
    const note = wrapper.find('[data-field="masking-note"]')
    expect(note.exists()).toBe(true)
    expect(note.text()).toContain('未经判定')
    expect(wrapper.find('[data-field="real-name-status"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('91130100**********')
    // MUST NOT 自行判定「已实名」或「未实名」
    expect(wrapper.text()).not.toContain('已实名')
    expect(wrapper.text()).not.toContain('未实名')
  })

  it('只渲染契约字段:脱敏值原样展示,契约外联系方式 / 证件号不进入模板', async () => {
    const { page } = serve(async () =>
      detailWithArchive({
        merchantId: MERCHANT_ID,
        name: '张*饭馆',
        category: '餐饮',
        creditScore: 90,
        license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
        // 契约外字段:哪怕服务端多回,页面也不得渲染
        contact: '13800138000',
        phone: '13800138000',
        idCard: '110101199001011234',
      }),
    )

    await page.load({ merchantId: MERCHANT_ID })

    const archive = page.model.value.archive
    expect(archive?.licenseNo).toBe('91130100**********')
    expect(Object.keys(archive ?? {})).not.toContain('contact')
    expect(Object.keys(archive ?? {})).not.toContain('phone')
    expect(Object.keys(archive ?? {})).not.toContain('idCard')

    const text = render(page).text()
    expect(text).toContain('91130100**********')
    expect(text).not.toContain('13800138000')
    expect(text).not.toContain('110101199001011234')
  })

  it('展示格式稳定:比率按百分比、信用分不补小数、金额两位小数', () => {
    expect(formatRate(0.95)).toBe('95.00%')
    expect(formatRate(undefined)).toBe('—')
    expect(formatScore(90)).toBe('90')
    expect(formatScore(90.5)).toBe('90.5')
    expect(formatMoney(15.5)).toBe('¥15.50')
    expect(toPriceVersionText(null)).toBeNull()
    expect(toCommitmentText({ status: 'REVOKED', updatedAt: '2026-01-15T10:30:00Z' })).toBe(
      '未成年人禁入承诺：已撤销',
    )
    expect(toCommitmentText(undefined)).toBeNull()
    expect(toAgeGateText({ restricted: false, updatedAt: '2026-01-15T10:30:00Z' })).toBe(
      '未成年人禁购标记：未开启',
    )
    expect(toAgeGateText(undefined)).toBeNull()
  })
})

describe('契约可空对象字段:null 与 undefined 同为「无该字段」', () => {
  // P-04 实测:GET /cred/merchants/{merchantId} 200 但 data.commitment=null,
  // 旧实现只判 undefined → 读 null.status 抛 TypeError,渲染中断、骨架永不退出。
  it('commitment=null 不抛错:退出加载骨架并渲染其余档案字段,不臆断成「未承诺」', async () => {
    const detail = {
      ...DETAIL,
      commitment: null,
      // ageGate 也按实测形态置空:两个可选对象字段一起缺省时页面仍正常
      ageGate: null,
    } as unknown as MerchantDetail
    const { page } = serve(async () => detail)

    await page.load({ merchantId: MERCHANT_ID })

    const model = page.model.value
    expect(model.mainState).toBe('ready')
    expect(model.commitmentText).toBeNull()
    expect(model.ageGateText).toBeNull()
    expect(model.archive?.name).toBe('张*饭馆')

    const wrapper = render(page)
    // 骨架已退出,主信息与价目表照常渲染
    expect(wrapper.find('.data-state__skeleton').exists()).toBe(false)
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('张*饭馆')
    expect(wrapper.text()).toContain('95.00%')
    expect(wrapper.text()).toContain('¥15.50')
    // 缺省即不展示该行:MUST NOT 臆断成「已承诺 / 未承诺 / 未开启」
    expect(wrapper.text()).not.toContain('未成年人禁入承诺')
    expect(wrapper.text()).not.toContain('未成年人禁购标记')
    expect(wrapper.text()).not.toContain('未承诺')
  })

  it('纯函数层:null 与 undefined 都返回 null(空档案判定同样把 null 当缺省)', () => {
    expect(toCommitmentText(null)).toBeNull()
    expect(toCommitmentText(undefined)).toBeNull()
    expect(toAgeGateText(null)).toBeNull()
    expect(toAgeGateText(undefined)).toBeNull()
    expect(isEmptyArchive({ archive: null } as unknown as MerchantDetail)).toBe(true)
    expect(
      toCommitmentText({ status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' }),
    ).toBe('未成年人禁入承诺：已签署')
  })
})

describe('缺参专用面板(任务 2.5 / BUG-010)', () => {
  it('缺 merchantId:标题「缺少店铺编号」、文本不含「店不存在」、不发档案请求', async () => {
    const { page, fetchDetail, fetchPrice, goShops } = serve(async () => DETAIL)

    await page.load({})

    expect(page.model.value.mainState).toBe('missing-param')
    expect(page.model.value.merchantId).toBeNull()
    // 缺参不是对象不存在:两个档案端点都不该被调用
    expect(fetchDetail).not.toHaveBeenCalled()
    expect(fetchPrice).not.toHaveBeenCalled()

    const wrapper = mount(ShopDetailBody, {
      props: { model: page.model.value },
      attrs: { onGoShops: goShops },
    })
    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(wrapper.find('[data-state="not-found"]').exists()).toBe(false)
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(false)

    const text = wrapper.text()
    expect(text).toContain('缺少店铺编号')
    expect(text).not.toContain('店不存在')
    // 提示从找好店重新进入,并给可达的返回动作
    expect(text).toContain('从找好店重新进入')
    const action = wrapper.find('.shop-detail__missing-action')
    expect(action.text()).toContain('返回找好店')
    await action.trigger('click')
    expect(goShops).toHaveBeenCalledTimes(1)
  })

  it('误用非契约参数名 id / 空白 merchantId 同样落缺参面板且不发请求', async () => {
    expect(parseShopQuery({ merchantId: 'm_1001' })).toBe('m_1001')
    expect(parseShopQuery({ id: 'm_1001' })).toBeNull()
    expect(parseShopQuery({ merchantId: '   ' })).toBeNull()
    expect(parseShopQuery({})).toBeNull()

    for (const query of [{ id: 'm_1001' }, { merchantId: '   ' }, {}]) {
      const { page, fetchDetail, fetchPrice } = serve(async () => DETAIL)
      await page.load(query)

      expect(fetchDetail).not.toHaveBeenCalled()
      expect(fetchPrice).not.toHaveBeenCalled()
      expect(page.model.value.mainState).toBe('missing-param')

      const wrapper = render(page)
      expect(wrapper.text()).toContain('缺少店铺编号')
      expect(wrapper.text()).not.toContain('店不存在')
    }
  })

  it('两种入口文案互斥:缺参只出现「缺少店铺编号」,404 + 3006 只出现「店不存在」', async () => {
    const missing = serve(async () => DETAIL)
    await missing.page.load({})
    const missingWrapper = render(missing.page)

    const notFound = serve(async () =>
      Promise.reject(new ApiError('对象不存在', { kind: 'business', code: 3006, status: 404 })),
    )
    await notFound.page.load({ merchantId: 'mer_not_exist' })
    const notFoundWrapper = render(notFound.page)

    // 缺参入口:只有缺参面板
    expect(missingWrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(missingWrapper.find('[data-state="not-found"]').exists()).toBe(false)
    expect(missingWrapper.text()).toContain('缺少店铺编号')
    expect(missingWrapper.text()).not.toContain('店不存在')

    // 404 + 3006 入口:只有「店不存在」面板
    expect(notFoundWrapper.find('[data-state="not-found"]').exists()).toBe(true)
    expect(notFoundWrapper.find('[data-state="missing-param"]').exists()).toBe(false)
    expect(notFoundWrapper.text()).toContain('店不存在')
    expect(notFoundWrapper.text()).not.toContain('缺少店铺编号')
  })
})

describe('空档案判定', () => {
  it('只认契约主体是否为空,不看是否存在其它聚合字段', () => {
    expect(isEmptyArchive(null)).toBe(true)
    expect(isEmptyArchive({})).toBe(true)
    expect(isEmptyArchive({ priceList: PRICE })).toBe(true)
    expect(isEmptyArchive({ archive: {} } as unknown as MerchantDetail)).toBe(true)
    expect(isEmptyArchive(DETAIL)).toBe(false)
  })
})

describe('时间展示口径:价目表 updatedAt 按东八区取日期(design D2 / spec「时间展示口径」)', () => {
  const priceAt = (updatedAt: string): PriceListQueryResult => ({ items: [], version: 4, updatedAt })

  it('UTC 截取会差一天的两个边界:22:30Z → 次日,15:59Z → 当日', () => {
    // 东八区次日 06:30:直接截 UTC 前 10 位会错成 01-15
    expect(toPriceVersionText(priceAt('2026-01-15T22:30:00Z'))).toBe('版本 v4 · 更新于 2026-01-16')
    // 东八区当日 23:59:仍在边界内
    expect(toPriceVersionText(priceAt('2026-01-15T15:59:00Z'))).toBe('版本 v4 · 更新于 2026-01-15')
    // 原有样例(东八区 18:30)不变
    expect(toPriceVersionText(priceAt('2026-01-15T10:30:00Z'))).toBe('版本 v4 · 更新于 2026-01-15')
    // 空值仍只出版本号,不拼「更新于」,也不落占位符
    expect(toPriceVersionText(priceAt(''))).toBe('版本 v4')
  })
})

describe('店不存在之外的错误走错误态并把文案交给 describeRequestError', () => {
  it('401 + 2001:错误态显示「登录已过期，请重新登录」,不误判成店不存在', async () => {
    const { page } = serve(async () =>
      Promise.reject(
        new ApiError('未认证', { kind: 'unauthenticated', code: 2001, status: 401 }),
      ),
    )

    await page.load({ merchantId: MERCHANT_ID })

    expect(page.model.value.mainState).toBe('error')
    expect(page.model.value.errorMessage).toBe('登录已过期，请重新登录')

    const wrapper = render(page)
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(true)
    expect(wrapper.text()).toContain('登录已过期，请重新登录')
    expect(wrapper.text()).not.toContain('店不存在')
    expect(wrapper.text()).not.toContain('缺少店铺编号')
  })

  it('网络错误走 errorKind=network,其余业务错误走 service', async () => {
    const network = serve(async () =>
      Promise.reject(new ApiError('网络异常,请检查网络后重试', { kind: 'network' })),
    )
    await network.page.load({ merchantId: MERCHANT_ID })
    expect(network.page.model.value.errorKind).toBe('network')

    const service = serve(async () =>
      Promise.reject(new ApiError('服务开小差', { kind: 'http', status: 500 })),
    )
    await service.page.load({ merchantId: MERCHANT_ID })
    expect(service.page.model.value.errorKind).toBe('service')
  })

  it('错误态重试重新发主信息与价目表请求(不重复解析 query)', async () => {
    let detailAttempts = 0
    const { page, fetchDetail } = serve(async () => {
      detailAttempts += 1
      if (detailAttempts === 1) throw new ApiError('服务开小差', { kind: 'http', status: 500 })
      return DETAIL
    })

    await page.load({ merchantId: MERCHANT_ID })
    expect(page.model.value.mainState).toBe('error')

    await page.retryMain()
    expect(fetchDetail).toHaveBeenCalledTimes(2)
    expect(page.model.value.mainState).toBe('ready')
  })
})

describe('页面装配', () => {
  it('SFC 可挂载:首帧为加载态骨架,不白屏', () => {
    const wrapper = mount(ShopDetailPageView)

    expect(wrapper.find('.data-state__skeleton').exists()).toBe(true)
    expect(wrapper.find('[data-page="P-04"]').exists()).toBe(true)
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-010:缺 merchantId 曾与「店铺不存在」共用「店不存在」标题;任务 2.5 修复后转正。
  it('BUG-010:缺 merchantId 走「缺少店铺编号」专用面板,不显示「店不存在」', async () => {
    const { page, fetchDetail } = serve(async () => DETAIL)
    await page.load({})
    const wrapper = render(page)

    expect(page.model.value.mainState).toBe('missing-param')
    expect(fetchDetail).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('缺少店铺编号')
    expect(wrapper.text()).not.toContain('店不存在')
    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(wrapper.find('[data-state="not-found"]').exists()).toBe(false)
  })
})
