/**
 * P-04 一店一档单测(任务 2.4;R9/R11:本机未起后端,「点验不存在的店铺 id」用等价单测覆盖)。
 *
 * 覆盖验收要求的五组:
 * - `3006` 与空数据分流:`404 + 3006` → 专用「店不存在」且不渲染档案字段;`200 + 空 archive`
 *   → empty 态且带引导动作;两者文案与结构互斥;
 * - 主信息一次取全:`merchantId` 只触发一次主信息请求(真实请求路径同样断言);
 * - 价目表独立装载:主信息成功、价目表空 / 失败 / 重试时,档案区照常渲染;
 * - 未实名脱敏:按契约 `realNameStatus` / `desensitized` 判定;`desensitized=true` 或
 *   `realNameStatus=UNREALNAMED` 时给出脱敏说明,两标记缺省时原样展示并注明未经判定,
 *   前端 MUST NOT 推断已实名 / 未实名;契约外敏感字段不进入模板;
 * - 参数名:query 只认 `merchantId`,直接用于契约路径(特殊字符经 encodeURIComponent),
 *   缺失或误用 `id` 时落「店不存在」且不发请求。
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
    items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: 15.5 }],
    version: 4,
    updatedAt: '2026-01-15T10:30:00Z',
  },
  commitment: { status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' },
  ageGate: { restricted: true, updatedAt: '2026-01-15T10:30:00Z' },
}

/** 契约形状的价目表(CRED-04 独立 `/price` 出参 `PriceListQueryResult`) */
const PRICE: PriceListQueryResult = {
  items: [
    { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: 15.5 },
    { name: '自采蔬菜', price: 8 },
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
    expect(wrapper.text()).not.toContain('店不存在')
    expect(wrapper.find('[data-state="not-found"]').exists()).toBe(false)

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
    expect(wrapper.find('[data-state="price"] .data-state__panel--empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('该店暂未公示价目表')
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

describe('参数名与缺参兜底', () => {
  it('query 只认契约参数名 merchantId;缺参 / 误用 id 时落「店不存在」且不发请求', async () => {
    expect(parseShopQuery({ merchantId: 'm_1001' })).toBe('m_1001')
    expect(parseShopQuery({ id: 'm_1001' })).toBeNull()
    expect(parseShopQuery({ merchantId: '   ' })).toBeNull()
    expect(parseShopQuery({})).toBeNull()

    const { page, fetchDetail, fetchPrice } = serve(async () => DETAIL)
    await page.load({ id: 'm_1001' })

    expect(fetchDetail).not.toHaveBeenCalled()
    expect(fetchPrice).not.toHaveBeenCalled()
    expect(page.model.value.mainState).toBe('not-found')

    const wrapper = render(page)
    expect(wrapper.text()).toContain('店不存在')
    expect(wrapper.find('[data-state="archive"]').exists()).toBe(false)
  })

  it('空 archive 判定只认契约主体是否为空,不看是否存在其它聚合字段', () => {
    expect(isEmptyArchive(null)).toBe(true)
    expect(isEmptyArchive({})).toBe(true)
    expect(isEmptyArchive({ priceList: PRICE })).toBe(true)
    expect(isEmptyArchive({ archive: {} } as unknown as MerchantDetail)).toBe(true)
    expect(isEmptyArchive(DETAIL)).toBe(false)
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
