/**
 * 首页两个数据区的取数、错误分类与互相隔离(P-02;tasks 2.2)。
 *
 * 父 agent R9:本机未起后端,「断网进入首页」用 fake transport 制造失败来等价覆盖:
 * - 网络类失败:`fail: 'request:fail'` → `describeRequestError` 的 `network` → DataState `network`;
 * - 服务类失败:HTTP 500 → 归一为 `http` → DataState `service`。
 *
 * 断言重点:
 * - 两个接口各只请求一次,路径与查询参数与契约一致;
 * - 红黑榜只取契约内字段,不出现契约外字段;
 * - 一区失败时另一区仍 `ready`(单卡失败不影响其余区域),`loadHomeSections` 不因失败 reject;
 * - 空列表是空态而不是错误态;重试只重载本区。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import {
  ACCOUNT_PATH,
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
  it('两个数据区各请求一次,/acc/me 无查询串,/cred/redblack 只带契约内参数', async () => {
    const fake = installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
        : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await loadHomeSections(sections)

    expect(fake.calls).toHaveLength(2)
    const urls = fake.calls.map((call) => call.url)
    expect(urls).toContain(ACCOUNT_PATH)
    expect(urls).toContain(
      `${RED_BLACK_PATH}?page=${RED_BLACK_SUMMARY_QUERY.page}&pageSize=${RED_BLACK_SUMMARY_QUERY.pageSize}&listType=${RED_BLACK_SUMMARY_QUERY.listType}&type=${RED_BLACK_SUMMARY_QUERY.type}`,
    )
    expect(sections.account.state.value).toBe('ready')
    expect(sections.redBlack.state.value).toBe('ready')
  })

  it('红黑榜只映射契约内字段:摘要行键集是 RedBlackItem 键集的子集,且无契约外字段', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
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
      call.url.startsWith(RED_BLACK_PATH) ? { fail: 'request:fail' } : successEnvelope(ACCOUNT),
    )
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.redBlack.state.value).toBe('error')
    expect(sections.redBlack.errorKind.value).toBe('network')
    expect(sections.redBlack.data.value).toBeNull()
    expect(sections.account.state.value).toBe('ready')
    expect(sections.account.data.value?.mobile).toBe('138****8000')
  })

  it('账户区失败 → 该区 error(service),红黑榜区照常 ready', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope(RED_BLACK_PAGE)
        : { statusCode: 500, data: '<html>oops</html>' },
    )
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.account.state.value).toBe('error')
    expect(sections.account.errorKind.value).toBe('service')
    expect(sections.redBlack.state.value).toBe('ready')
    expect(sections.redBlack.data.value?.[0]?.name).toBe('张*饭馆')
  })

  it('两个接口都失败时,两个区各自呈错误态且装载不抛错', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()

    await expect(loadHomeSections(sections)).resolves.toBeUndefined()

    expect(sections.account.state.value).toBe('error')
    expect(sections.redBlack.state.value).toBe('error')
  })
})

describe('首页空态与重试', () => {
  it('红黑榜接口成功但列表为空 → empty(不是 error)', async () => {
    installFakeUni((call) =>
      call.url.startsWith(RED_BLACK_PATH)
        ? successEnvelope({ ...RED_BLACK_PAGE, list: [], total: 0 })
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
