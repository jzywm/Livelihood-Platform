/**
 * 首页三个数据区的取数、错误分类与互相隔离(P-02;tasks 2.2;add-personalized-recommendation 8.1~8.3)。
 *
 * 父 agent R9:本机未起后端,「断网进入首页」用 fake transport 制造失败来等价覆盖:
 * - 网络类失败:`fail: 'request:fail'` → `describeRequestError` 的 `network` → DataState `network`;
 * - 服务类失败:HTTP 500 → 归一为 `http` → DataState `service`。
 *
 * 断言重点:
 * - 三个接口各只请求一次,路径与查询参数与契约一致;推荐请求为 POST 且请求体 `trustedOnly=false`;
 * - 红黑榜只取契约内字段,不出现契约外字段;
 * - 一区失败时其余区仍 `ready`(单卡失败不影响其余区域),`loadHomeSections` 不因失败 reject;
 * - 空列表是空态而不是错误态;重试只重载本区。
 * - 「为你推荐」:候选顺序与理由原样、`demo` 标注依据、`mode` 通用/个性化、
 *   未登录 / 画像缺失的引导、空态 / 候选不足 / page_fallback / 5xx / 超时、
 *   重试只重发推荐、关闭个性化后下一次请求即时回退 `mode=GENERAL`(无需重建数据区)。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import type { RecordedUniCall } from '../../request/test-utils/fake-uni'
import { SESSION_STORAGE_KEYS } from '../../session'
import { tryRuntime } from '../../runtime/uni'
import {
  ACCOUNT_PATH,
  RECOMMEND_PATH,
  RED_BLACK_PATH,
  RED_BLACK_SUMMARY_QUERY,
  createHomeSections,
  loadHomeSections,
  toHomeErrorKind,
} from './home-data'

/** `RedBlackItem` 契约字段全集(services/cred/docs/openapi.yaml),用于断言「不新增契约外字段」 */
const RED_BLACK_CONTRACT_KEYS = [
  'subjectId',
  'name',
  'subjectType',
  'score',
  'listType',
  'reason',
  'updatedAt',
]

/** 账户契约出参(services/acc/docs/openapi.yaml 的 Account,必填字段齐全) */
const ACCOUNT = {
  accountId: 'acc_6d5e4f3a2b1c',
  role: 'CONSUMER',
  realNameStatus: 'REALNAMED',
  walletStatus: 'ACTIVE',
  mobile: '138****8000',
}

/** 红黑榜契约出参(services/cred/docs/openapi.yaml 的 RedBlackPage) */
const RED_BLACK_PAGE = {
  list: [
    {
      subjectId: 'm_20260825001',
      name: '张*饭馆',
      subjectType: 'MERCHANT',
      score: 92,
      listType: 'RED',
      reason: '放心供应商',
      updatedAt: '2026-11-16T09:10:00Z',
    },
  ],
  total: 1,
  page: 1,
  pageSize: 5,
}

/** 成功信封(code = 0) */
const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data, traceId: 'trace-home' },
})

/**
 * 推荐响应桩(契约 v1.2.0 的 `RecommendResult`):
 * 三条候选故意不按价格/名称排列,用来锁定「端侧不重排、不截断」;顺序即断言顺序。
 */
const RECOMMEND_CANDIDATES = [
  {
    itemId: 'item_food_rice_001',
    name: '五常大米 5kg',
    category: '食材',
    price: 59.9,
    creditScore: 92,
    traceComplete: true,
    reviewRate: 0.96,
    reasons: ['供应商信用分 92,高于放心线 90', '溯源信息完整', '价格低于同类均价 8%', '好评率 96%'],
  },
  {
    itemId: 'item_food_oil_002',
    name: '非转基因食用油 5L',
    category: '食材',
    price: 79,
    creditScore: 88,
    traceComplete: true,
    reasons: ['供应商信用分 88', '溯源信息完整', '价格低于同类均价 5%'],
  },
  {
    itemId: 'item_flour_003',
    name: '高筋面粉 10kg',
    category: '食材',
    price: 45,
    creditScore: 85,
    traceComplete: false,
    reviewRate: 0.91,
    reasons: ['供应商信用分 85', '溯源信息不完整,已如实标注'],
  },
] as const

const RECOMMEND_PAGE = {
  candidates: RECOMMEND_CANDIDATES,
  insufficient: false,
  notice: null,
  mode: 'GENERAL',
  degraded: 'profile_missing',
  demo: false,
  personalized: false,
}

/**
 * 在 fake uni 上补本地存储,用于构造「已登录」会话(readSession 只读四枚键)。
 * 必须在 `installFakeUni` 之后调用(后者会重置运行时对象)。
 */
const seedSession = (): void => {
  const runtime = tryRuntime<Record<string, unknown>>('pages/home/home-data.spec')
  if (runtime === null) return
  const values: Record<string, unknown> = {
    [SESSION_STORAGE_KEYS.accessToken]: 'access-token',
    [SESSION_STORAGE_KEYS.refreshToken]: 'refresh-token',
    [SESSION_STORAGE_KEYS.accessExpiresAt]: Date.now() + 900_000,
    [SESSION_STORAGE_KEYS.refreshExpiresAt]: Date.now() + 7 * 24 * 60 * 60 * 1000,
  }
  runtime.getStorageSync = (key: string) => values[key]
  runtime.setStorageSync = (key: string, value: unknown) => {
    values[key] = value
  }
  runtime.removeStorageSync = (key: string) => {
    delete values[key]
  }
}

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

describe('首页取数:路径与契约参数', () => {
  it('三个数据区各请求一次,/acc/me 无查询串,/cred/redblack 只带契约内参数,/assist/recommend 为 POST', async () => {
    const fake = installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
        : call.url.startsWith(RECOMMEND_PATH)
          ? successEnvelope(RECOMMEND_PAGE)
          : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await loadHomeSections(sections)

    expect(fake.calls).toHaveLength(3)
    const urls = fake.calls.map((call) => call.url)
    expect(urls).toContain(ACCOUNT_PATH)
    expect(urls).toContain(
      `${RED_BLACK_PATH}?page=${RED_BLACK_SUMMARY_QUERY.page}&pageSize=${RED_BLACK_SUMMARY_QUERY.pageSize}&listType=${RED_BLACK_SUMMARY_QUERY.listType}&type=${RED_BLACK_SUMMARY_QUERY.type}`,
    )
    expect(urls).toContain(RECOMMEND_PATH)
    const recommendCall = fake.calls.find((call) => call.url === RECOMMEND_PATH)
    expect(recommendCall?.method).toBe('POST')
    expect(JSON.parse(String(recommendCall?.data))).toEqual({ trustedOnly: false })
    expect(sections.account.state.value).toBe('ready')
    expect(sections.redBlack.state.value).toBe('ready')
    expect(sections.recommend.state.value).toBe('ready')
  })

  it('红黑榜只映射契约内字段:摘要行键集是 RedBlackItem 键集的子集,且无契约外字段', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
        : call.url.startsWith(RECOMMEND_PATH)
          ? successEnvelope(RECOMMEND_PAGE)
          : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await loadHomeSections(sections)

    const rows = sections.redBlack.data.value ?? []
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row).toBeDefined()
    expect(row?.name).toBe('张*饭馆')
    expect(row?.score).toBe(92)
    expect(row?.listType).toBe('RED')
    expect(row?.subjectType).toBe('MERCHANT')
    expect(row?.reason).toBe('放心供应商')
    // 只取契约内字段,不新增契约外字段
    expect(Object.keys(row ?? {}).every((key) => RED_BLACK_CONTRACT_KEYS.includes(key))).toBe(true)
    expect(Object.keys(row ?? {}).sort()).toEqual(
      ['listType', 'name', 'reason', 'score', 'subjectId', 'subjectType'].sort(),
    )
    expect(sections.account.data.value).toEqual({
      role: 'CONSUMER',
      realNameStatus: 'REALNAMED',
      mobile: '138****8000',
    })
  })
})

describe('首页错误分类:网络 vs 服务(describeRequestError)', () => {
  it('网络失败归到 network,文案取 describeRequestError', async () => {
    const sections = createHomeSections()
    installFakeUni(() => ({ fail: 'request:fail' }))

    await sections.redBlack.load()

    expect(sections.redBlack.state.value).toBe('error')
    expect(sections.redBlack.errorKind.value).toBe('network')
    expect(sections.redBlack.errorMessage.value).toBe('网络异常,请检查网络后重试')
  })

  it('HTTP 500 归到 service,与网络失败可区分', async () => {
    const sections = createHomeSections()
    installFakeUni(() => ({ statusCode: 500, data: '<html>oops</html>' }))

    await sections.account.load()

    expect(sections.account.state.value).toBe('error')
    expect(sections.account.errorKind.value).toBe('service')
    expect(sections.account.errorMessage.value).toBe('请求失败(HTTP 500)')
    // 映射函数本身是纯函数,单独锁定两档
    expect(toHomeErrorKind('timeout')).toBe('network')
    expect(toHomeErrorKind('http')).toBe('service')
    expect(toHomeErrorKind('business')).toBe('service')
    expect(toHomeErrorKind('forbidden')).toBe('service')
  })
})

describe('首页单卡失败不影响其余区域', () => {
  it('红黑榜失败 → 该区 error(network),账户区照常 ready', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? { fail: 'request:fail' }
        : call.url.startsWith(RECOMMEND_PATH)
          ? successEnvelope(RECOMMEND_PAGE)
          : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.redBlack.state.value).toBe('error')
    expect(sections.redBlack.errorKind.value).toBe('network')
    expect(sections.redBlack.data.value).toBeNull()
    expect(sections.account.state.value).toBe('ready')
    expect(sections.account.data.value?.mobile).toBe('138****8000')
    expect(sections.recommend.state.value).toBe('ready')
  })

  it('账户区失败 → 该区 error(service),红黑榜区与推荐区照常 ready', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
        : call.url.startsWith(RECOMMEND_PATH)
          ? successEnvelope(RECOMMEND_PAGE)
          : { statusCode: 500, data: '<html>oops</html>' },
    )
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.account.state.value).toBe('error')
    expect(sections.account.errorKind.value).toBe('service')
    expect(sections.redBlack.state.value).toBe('ready')
    expect(sections.redBlack.data.value?.[0]?.name).toBe('张*饭馆')
    expect(sections.recommend.state.value).toBe('ready')
  })

  it('三个接口都失败时,三个区各自呈错误态且装载不抛错', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.account.state.value).toBe('error')
    expect(sections.redBlack.state.value).toBe('error')
    expect(sections.recommend.state.value).toBe('error')
  })
})

describe('首页空态与重试', () => {
  it('红黑榜接口成功但列表为空 → empty(不是 error)', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope({ ...RED_BLACK_PAGE, list: [], total: 0 })
        : call.url.startsWith(RECOMMEND_PATH)
          ? successEnvelope(RECOMMEND_PAGE)
          : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await loadHomeSections(sections)

    expect(sections.redBlack.state.value).toBe('empty')
    expect(sections.redBlack.errorKind.value).toBeNull()
  })

  it('重试只重载本区:红黑榜先失败后成功,账户区不重复请求', async () => {
    let redBlackAttempts = 0
    const fake = installFakeUni((call) => {
      if (!call.url.startsWith(RED_BLACK_PATH)) return successEnvelope(ACCOUNT)
      redBlackAttempts += 1
      return redBlackAttempts === 1
        ? { fail: 'request:fail' }
        : successEnvelope(RED_BLACK_PAGE)
    })
    const sections = createHomeSections()

    await sections.account.load()
    await sections.redBlack.load()
    expect(sections.redBlack.state.value).toBe('error')
    const accountCallsBeforeRetry = fake.calls.filter((call) => call.url === ACCOUNT_PATH).length

    await sections.redBlack.load()

    expect(sections.redBlack.state.value).toBe('ready')
    expect(sections.redBlack.data.value?.[0]?.name).toBe('张*饭馆')
    expect(fake.calls.filter((call) => call.url === ACCOUNT_PATH)).toHaveLength(
      accountCallsBeforeRetry,
    )
  })
})

/** 桩响应:成功(状态 + 体)或失败(errMsg 文本) */
type StubResponse =
  | { readonly statusCode: number; readonly data?: unknown }
  | { readonly fail: string }

const isStubResponder = (
  value: unknown,
): value is (call: RecordedUniCall) => StubResponse => typeof value === 'function'

/** 首页三分派桩:账户 / 红黑榜默认成功,推荐由 `recommend`(响应对象或自定义 responder)决定 */
const installHomeStub = (recommend: unknown) =>
  installFakeUni((call) => {
    if (call.url.startsWith(RED_BLACK_PATH)) return successEnvelope(RED_BLACK_PAGE)
    if (!call.url.startsWith(RECOMMEND_PATH)) return successEnvelope(ACCOUNT)
    return isStubResponder(recommend) ? recommend(call) : successEnvelope(recommend)
  })

describe('首页「为你推荐」:候选、顺序与理由原样(任务 8.1)', () => {
  it('候选顺序与条数等于服务端返回,理由逐条原样保留,不重排、不截断', async () => {
    installHomeStub(RECOMMEND_PAGE)
    const sections = createHomeSections()

    await loadHomeSections(sections)

    const data = sections.recommend.data.value
    expect(sections.recommend.state.value).toBe('ready')
    expect(data?.candidates.map((candidate) => candidate.itemId)).toEqual([
      'item_food_rice_001',
      'item_food_oil_002',
      'item_flour_003',
    ])
    expect(data?.candidates.map((candidate) => candidate.name)).toEqual([
      '五常大米 5kg',
      '非转基因食用油 5L',
      '高筋面粉 10kg',
    ])
    expect(data?.candidates[0]?.reasons).toEqual(RECOMMEND_CANDIDATES[0].reasons)
    expect(data?.candidates[1]?.reasons).toEqual(RECOMMEND_CANDIDATES[1].reasons)
    expect(data?.candidates[2]?.reasons).toEqual(RECOMMEND_CANDIDATES[2].reasons)
    expect(data?.mode).toBe('GENERAL')
    expect(data?.degraded).toBe('profile_missing')
    expect(data?.demo).toBe(false)
    expect(data?.insufficient).toBe(false)
    expect(data?.notice).toBeNull()
    // 规范化结果只暴露页面模型字段,不透传契约外字段
    expect(Object.keys(data ?? {}).sort()).toEqual(
      ['candidates', 'degraded', 'demo', 'insufficient', 'mode', 'notice', 'personalized'].sort(),
    )
  })

  it('demo=true 原样保留为 data.demo=true(逐卡「演示数据」标的依据)', async () => {
    installHomeStub({ ...RECOMMEND_PAGE, demo: true })
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.data.value?.demo).toBe(true)
  })

  it('旧响应缺 v1.2.0 字段 / 未知降级码:按缺省(通用、非演示、未降级、personalized=false)处理', async () => {
    installHomeStub({
      candidates: [],
      insufficient: false,
      notice: '   ',
      degraded: 'unknown_degrade_code',
    })
    const sections = createHomeSections()

    await sections.recommend.load()

    const data = sections.recommend.data.value
    expect(data?.mode).toBe('GENERAL')
    expect(data?.degraded).toBeNull()
    expect(data?.demo).toBe(false)
    expect(data?.personalized).toBe(false)
    expect(data?.notice).toBeNull()
  })

  it('mode=PERSONALIZED 时 personalized 为 true;mode 缺失时按 GENERAL', async () => {
    installHomeStub({ ...RECOMMEND_PAGE, mode: 'PERSONALIZED', personalized: true })
    const personalized = createHomeSections()
    await personalized.recommend.load()
    expect(personalized.recommend.data.value?.mode).toBe('PERSONALIZED')
    expect(personalized.recommend.data.value?.personalized).toBe(true)

    installHomeStub({ candidates: RECOMMEND_CANDIDATES, insufficient: false })
    const general = createHomeSections()
    await general.recommend.load()
    expect(general.recommend.data.value?.mode).toBe('GENERAL')
    expect(general.recommend.data.value?.personalized).toBe(false)
  })

  it('candidates 非数组(坏响应/旧桩)时按空候选防御,不抛错', async () => {
    installHomeStub({ insufficient: false, notice: null })
    const sections = createHomeSections()

    await expect(sections.recommend.load()).resolves.toBeUndefined()

    expect(sections.recommend.state.value).toBe('empty')
    expect(sections.recommend.data.value?.candidates).toEqual([])
  })
})

describe('首页「为你推荐」:通用结果与「完善画像」引导(任务 8.2)', () => {
  it('未登录 + 服务端返回 mode=GENERAL → 显示通用结果并显示引导,loggedIn=false', async () => {
    installHomeStub(RECOMMEND_PAGE)
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.loggedIn.value).toBe(false)
    expect(sections.recommend.data.value?.mode).toBe('GENERAL')
    expect(sections.recommend.data.value?.candidates).toHaveLength(3)
    expect(sections.recommend.showProfileGuide.value).toBe(true)
  })

  it('已登录 + mode=GENERAL + degraded=profile_missing → 显示引导,loggedIn=true', async () => {
    installHomeStub(RECOMMEND_PAGE)
    seedSession()
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.loggedIn.value).toBe(true)
    expect(sections.recommend.showProfileGuide.value).toBe(true)
  })

  it('已登录 + mode=PERSONALIZED → 不显示引导(loggedIn=true)', async () => {
    installHomeStub({ ...RECOMMEND_PAGE, mode: 'PERSONALIZED', degraded: null, personalized: true })
    seedSession()
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.loggedIn.value).toBe(true)
    expect(sections.recommend.data.value?.mode).toBe('PERSONALIZED')
    expect(sections.recommend.showProfileGuide.value).toBe(false)
  })

  it('已登录 + mode=GENERAL + degraded=llm → 不显示画像引导(降级原因不是缺画像)', async () => {
    installHomeStub({ ...RECOMMEND_PAGE, degraded: 'llm' })
    seedSession()
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.showProfileGuide.value).toBe(false)
  })
})

describe('首页「为你推荐」:空态与候选不足(任务 8.1)', () => {
  it('0 候选且 insufficient=false → empty(不是 error)', async () => {
    installHomeStub({ ...RECOMMEND_PAGE, candidates: [], insufficient: false, degraded: null })
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.state.value).toBe('empty')
    expect(sections.recommend.errorKind.value).toBeNull()
    expect(sections.recommend.data.value?.candidates).toEqual([])
    expect(sections.recommend.data.value?.notice).toBeNull()
  })

  it('insufficient=true → insufficient,保留候选与 notice;notice 空白时归一为 null', async () => {
    installHomeStub({
      ...RECOMMEND_PAGE,
      candidates: [RECOMMEND_CANDIDATES[0]],
      insufficient: true,
      degraded: 'insufficient',
      notice: '当前品类符合「放心」标准的在售商品较少,已为您展示最接近的选项',
    })
    const sections = createHomeSections()
    await sections.recommend.load()
    expect(sections.recommend.state.value).toBe('insufficient')
    expect(sections.recommend.data.value?.notice).toBe(
      '当前品类符合「放心」标准的在售商品较少,已为您展示最接近的选项',
    )
    expect(sections.recommend.data.value?.candidates.map((candidate) => candidate.itemId)).toEqual([
      'item_food_rice_001',
    ])

    installHomeStub({ ...RECOMMEND_PAGE, insufficient: true, degraded: 'insufficient', notice: '  ' })
    const withoutNotice = createHomeSections()
    await withoutNotice.recommend.load()
    expect(withoutNotice.recommend.state.value).toBe('insufficient')
    expect(withoutNotice.recommend.data.value?.notice).toBeNull()
  })

  it('insufficient=true 且 0 候选 → 仍是 insufficient(不是 empty,不丢契约提示)', async () => {
    installHomeStub({
      ...RECOMMEND_PAGE,
      candidates: [],
      insufficient: true,
      degraded: 'insufficient',
      notice: '当前品类在售商品不足',
    })
    const sections = createHomeSections()

    await sections.recommend.load()

    expect(sections.recommend.state.value).toBe('insufficient')
    expect(sections.recommend.data.value?.notice).toBe('当前品类在售商品不足')
  })
})

describe('首页「为你推荐」:5xx / 超时 / page_fallback 与重试(任务 8.1、8.3)', () => {
  it('推荐接口 HTTP 500 → 推荐区 error(service),账户区与红黑榜区照常 ready', async () => {
    installHomeStub(() => ({ statusCode: 500, data: '<html>oops</html>' }))
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.recommend.state.value).toBe('error')
    expect(sections.recommend.errorKind.value).toBe('service')
    expect(sections.recommend.errorMessage.value).toBe('请求失败(HTTP 500)')
    expect(sections.recommend.data.value).toBeNull()
    expect(sections.account.state.value).toBe('ready')
    expect(sections.account.data.value?.mobile).toBe('138****8000')
    expect(sections.redBlack.state.value).toBe('ready')
    expect(sections.redBlack.data.value?.[0]?.name).toBe('张*饭馆')
  })

  it('推荐接口超时 → 推荐区 error(network),文案取 describeRequestError 的超时文案;其余区照常 ready', async () => {
    installHomeStub(() => ({ fail: 'request:fail timeout' }))
    const sections = createHomeSections()

    await loadHomeSections(sections)

    expect(sections.recommend.state.value).toBe('error')
    expect(sections.recommend.errorKind.value).toBe('network')
    expect(sections.recommend.errorMessage.value).toBe('请求超时,请稍后重试')
    expect(sections.account.state.value).toBe('ready')
    expect(sections.redBlack.state.value).toBe('ready')
  })

  it('推荐接口网络失败 → 推荐区 error(network),文案取 describeRequestError 的网络文案', async () => {
    installHomeStub(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()

    await loadHomeSections(sections)

    expect(sections.recommend.state.value).toBe('error')
    expect(sections.recommend.errorKind.value).toBe('network')
    expect(sections.recommend.errorMessage.value).toBe('网络异常,请检查网络后重试')
  })

  it('degraded=page_fallback 按错误态处理,不伪造候选;文案优先取 notice,缺省用页面兜底文案', async () => {
    installHomeStub({
      ...RECOMMEND_PAGE,
      candidates: [],
      degraded: 'page_fallback',
      notice: '候选服务暂不可用,请稍后重试',
    })
    const withNotice = createHomeSections()
    await withNotice.recommend.load()
    expect(withNotice.recommend.state.value).toBe('error')
    expect(withNotice.recommend.errorKind.value).toBe('service')
    expect(withNotice.recommend.errorMessage.value).toBe('候选服务暂不可用,请稍后重试')
    expect(withNotice.recommend.data.value).toBeNull()

    installHomeStub({ ...RECOMMEND_PAGE, candidates: [], degraded: 'page_fallback', notice: null })
    const withoutNotice = createHomeSections()
    await withoutNotice.recommend.load()
    expect(withoutNotice.recommend.state.value).toBe('error')
    expect(withoutNotice.recommend.errorMessage.value).toBe('推荐服务暂不可用，请稍后重试')
    expect(withoutNotice.recommend.data.value).toBeNull()
  })

  it('重试只重发推荐:推荐先失败后成功,账户区与红黑榜区不重复请求', async () => {
    let recommendAttempts = 0
    const fake = installHomeStub(() => {
      recommendAttempts += 1
      return recommendAttempts === 1
        ? { fail: 'request:fail' }
        : successEnvelope(RECOMMEND_PAGE)
    })
    const sections = createHomeSections()

    await loadHomeSections(sections)
    expect(sections.recommend.state.value).toBe('error')
    const accountCallsBeforeRetry = fake.calls.filter((call) => call.url === ACCOUNT_PATH).length
    const redBlackCallsBeforeRetry = fake.calls.filter((call) =>
      call.url.startsWith(RED_BLACK_PATH),
    ).length

    await sections.recommend.load()

    expect(sections.recommend.state.value).toBe('ready')
    expect(sections.recommend.data.value?.candidates).toHaveLength(3)
    expect(fake.calls.filter((call) => call.url === ACCOUNT_PATH)).toHaveLength(
      accountCallsBeforeRetry,
    )
    expect(
      fake.calls.filter((call) => call.url.startsWith(RED_BLACK_PATH)),
    ).toHaveLength(redBlackCallsBeforeRetry)
    expect(
      fake.calls.filter((call) => call.url === RECOMMEND_PATH),
    ).toHaveLength(2)
  })
})

describe('首页「为你推荐」:关闭个性化后即时回退(任务 8.3)', () => {
  it('同一数据区连续两次 load:第一次 PERSONALIZED,第二次 GENERAL(无需重建/重启会话)', async () => {
    const responses = [
      { ...RECOMMEND_PAGE, mode: 'PERSONALIZED', degraded: null, personalized: true },
      { ...RECOMMEND_PAGE, mode: 'GENERAL', degraded: 'personalization_off', personalized: false },
    ]
    let recommendAttempt = 0
    installHomeStub(() => {
      const response = responses[Math.min(recommendAttempt, responses.length - 1)]
      recommendAttempt += 1
      return successEnvelope(response)
    })
    const sections = createHomeSections()
    const recommendSection = sections.recommend

    await sections.recommend.load()
    expect(sections.recommend.data.value?.mode).toBe('PERSONALIZED')
    expect(sections.recommend.data.value?.personalized).toBe(true)
    expect(sections.recommend.state.value).toBe('ready')

    // 关闭个性化后下一次请求返回 GENERAL:不新建数据区,直接即时回退
    await sections.recommend.load()

    expect(sections.recommend).toBe(recommendSection)
    expect(recommendAttempt).toBe(2)
    expect(sections.recommend.data.value?.mode).toBe('GENERAL')
    expect(sections.recommend.data.value?.personalized).toBe(false)
    expect(sections.recommend.data.value?.degraded).toBe('personalization_off')
    expect(sections.recommend.data.value?.candidates.map((candidate) => candidate.itemId)).toEqual(
      ['item_food_rice_001', 'item_food_oil_002', 'item_flour_003'],
    )
    expect(sections.recommend.state.value).toBe('ready')
  })
})
