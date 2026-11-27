/**
 * acc 联调 handler:登录三接口 + 监管资金流水审计列表。
 *
 * 登录三接口(openspec 变更 `add-frontend-home-first-screen` 任务 2.3):
 * 登录链路依赖 ACC-01 / ACC-02 / ACC-06。本地未起 ACC 后端时登录会一律失败,首页仍然看不见
 * ——故由既有联调通道承接这三个端点,让「取图 → 校验 → 登录 → 写会话 → 回跳」在**无后端**
 * 时也能走通。
 *
 * ACC-17 `GET /acc/funds/audit`(openspec/changes/add-supervise-workbench-page 任务 4.1):
 * 监管工作台的「资金待对账」卡与 R-11 落地页用同一端点、同一筛选参数,按 design.md D2
 * 以 `page=1&pageSize=1` 读 `total`(不新增统计端点),卡片数字才能等于落地页首屏总数。
 * 它只在本地起前端联调时生效(VITE_MSW_ENABLED),真实联调关掉 MSW 后仍直连网关。
 *
 * 边界(必须与真实后端区分开):
 * - 只承接**这四个端点**,其余 /acc/* 请求仍按 `onUnhandledRequest: 'bypass'` 直连网关
 *   (acc 是已有后端的服务,联调通道不得抢走它的职责,见 `handlers/fallback.ts` 文件头);
 * - 假数据只在本目录出现,页面组件不得内置(design.md D4 硬约束);
 * - **mock 能登录 ≠ 联调通过**:真实语义(限流、验证码过期、一次性票据消费、token 轮换)
 *   仍由 ACC 后端决定,mock 只保证「结构合法 + 闭环可走通」;
 * - 审计流水样本放在 `mocks/fixtures/supervise-workbench.ts`,与计数用例共用一份数据。
 *
 * 契约字段名逐字取自生成物(`packages/api-client/src/generated/acc.d.ts`):
 * - `CaptchaChallenge`:captchaId / type / backgroundImage / expireAt;
 * - `CaptchaVerifyResult`:success / verifyToken;
 * - `LoginRequest`:mobile / captchaToken;`SessionView`:accessToken / tokenType / expiresIn /
 *   accountId / role / mfa(长 token refresh 仅经 Set-Cookie,不在响应体内,故 mock 也不返回它)。
 *
 * 形状自证:`MockData<…>` / `MockBody<…>` 注解(见 `mocks/types.ts`)让结构不合法在
 * `pnpm typecheck` 阶段直接失败;运行期断言见 `handlers.test.ts`。
 */
import { http } from 'msw'
import type { acc } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'
// 监管工作台四卡计数(openspec/changes/add-supervise-workbench-page 任务 4.1):
// 审计流水与 handlers.test.ts 共用同一份 fixture(pageSize=1 读 total,design.md D2)
import { FUNDS_AUDIT_FLOWS } from '../fixtures/supervise-workbench'

type Paths = acc.ContractPaths
type CaptchaChallenge = MockData<Paths, '/acc/captcha', 'get'>
type CaptchaVerifyResult = MockData<Paths, '/acc/captcha/verify', 'post'>
type SessionView = MockData<Paths, '/acc/auth/login', 'post'>
type FundsAuditFlowPage = MockData<Paths, '/acc/funds/audit', 'get'>
type FundsAuditFlow = NonNullable<FundsAuditFlowPage['list']>[number]
type CaptchaVerifyBody = MockBody<Paths, '/acc/captcha/verify', 'post'>
type LoginBody = MockBody<Paths, '/acc/auth/login', 'post'>

/** 固定挑战 ID(校验时回传,页面不解析内容) */
const CAPTCHA_ID = 'cap_mock_0001'

/** 固定图形验证码答案:只有这一个值能通过 ACC-02,其余一律 success=false(验证失败支线) */
const CAPTCHA_ANSWER = '1234'

/** ACC-02 成功时下发的一次性凭证;ACC-06 只认它,其余值返回 2001 */
const VERIFY_TOKEN = 'ct_mock_0001'

/** 登录成功后写入会话的账户标识(与 /acc/me 的 accountId 口径一致) */
const ACCOUNT_ID = 'acc_1001'

/** 短 token 占位:页面只透传给统一鉴权模块,不解析内容(命名带 MOCK_ 前缀,便于凭据粗筛识别为假值) */
const MOCK_ACCESS_TOKEN = 'mock-access-token'

/** 图形码有效期(契约 `expireAt` 为 date-time,每次请求按当前时间推 5 分钟) */
const CAPTCHA_TTL_MS = 5 * 60 * 1000

/**
 * 图形验证码占位图:内联 SVG(不引外网资源),把固定答案画出来,
 * 这样无后端时人眼能读到码并完成一次真实登录;色值取默认(不在此硬编码主题色)。
 */
const CAPTCHA_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">' +
    '<text x="60" y="28" font-family="monospace" font-size="22" text-anchor="middle" letter-spacing="4">' +
    `${CAPTCHA_ANSWER}</text></svg>`,
)}`

/**
 * 对账状态:契约 `FundsAuditFlow.reconcileStatus` 的三个枚举
 * (`services/acc/docs/openapi.yaml:1017-1019`)。契约只声明这三个值、没有「忽略非法值」
 * 语义,真实后端也对枚举外取值显式回 `1003`(`FundsController.java`);mock 因此同口径:
 * 枚举外 → `fail(1003)`,缺省(不传)仍表示「不筛选」。
 */
const RECONCILE_STATUSES = ['PENDING', 'RECONCILED', 'DIFF'] as const

type ReconcileStatus = (typeof RECONCILE_STATUSES)[number]

const isReconcileStatus = (value: string | null): value is ReconcileStatus =>
  value !== null && (RECONCILE_STATUSES as readonly string[]).includes(value)

/** 读取查询参数:缺省或空白一律视为「未传该筛选」(与 cred handler 同口径) */
const queryParam = (url: URL, name: string): string | null => {
  const value = url.searchParams.get(name)
  return value === null || value.trim() === '' ? null : value.trim()
}

/**
 * 按 ACC-17 契约声明的 query 过滤资金审计流水
 * (openspec/changes/add-supervise-workbench-page 任务 4.1;计数用 pageSize=1 读 total,design.md D2)。
 *
 * - `reconcileStatus` 的枚举校验在 handler 入口完成(枚举外 → 1003,与真实后端同口径),
 *   这里只做等值过滤,缺省即不筛选;
 * - `from` / `to` 为 `date`(YYYY-MM-DD),比较 `occurredAt` 的 UTC 日期部分,
 *   两端均含(契约 description 只写「支持日期筛选」,含端点是分页查询的常规口径);
 * - 过滤后的集合才交给 `paginate`,因此 `total` 是过滤后的全量条数,
 *   `pageSize=1` 时 `list.length === 1` 而 `total` 仍是全量。
 */
const filterFundsAudit = (
  items: readonly FundsAuditFlow[],
  request: Request,
): FundsAuditFlow[] => {
  const url = new URL(request.url)
  const reconcileStatus = queryParam(url, 'reconcileStatus')
  const from = queryParam(url, 'from')
  const to = queryParam(url, 'to')

  return items.filter((item) => {
    if (reconcileStatus !== null && item.reconcileStatus !== reconcileStatus) return false
    const occurredOn = item.occurredAt.slice(0, 10)
    if (from !== null && occurredOn < from) return false
    if (to !== null && occurredOn > to) return false
    return true
  })
}

export const accHandlers = [
  /**
   * ACC-01 获取人机验证:页面以 `type=IMAGE` 取图形码(design.md D2:不做滑块)。
   * 返回 captchaId + 图片 + 过期时间;`type` 按请求回显,缺省按契约取 SLIDER。
   */
  http.get(apiPattern('/acc/captcha'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const requested = new URL(request.url).searchParams.get('type')
    const challenge: CaptchaChallenge = {
      captchaId: CAPTCHA_ID,
      type: requested === 'IMAGE' ? 'IMAGE' : 'SLIDER',
      // 滑块缺口图仅 SLIDER 使用;图形码只给背景图
      backgroundImage: requested === 'IMAGE' ? CAPTCHA_IMAGE : null,
      sliderImage: requested === 'IMAGE' ? null : CAPTCHA_IMAGE,
      expireAt: new Date(Date.now() + CAPTCHA_TTL_MS).toISOString(),
    }
    return ok(challenge)
  }),

  /**
   * ACC-02 校验人机验证结果:答案错误 / 挑战过期按契约返回 `success=false`(HTTP 200,非错误),
   * 页面据此提示并重取;成功时下发一次性 `verifyToken`。
   */
  http.post(apiPattern('/acc/captcha/verify'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const body = (await request.json()) as CaptchaVerifyBody
    const passed = body.captchaId === CAPTCHA_ID && (body.code ?? '').trim() === CAPTCHA_ANSWER
    const result: CaptchaVerifyResult = passed
      ? { success: true, verifyToken: VERIFY_TOKEN }
      : { success: false, verifyToken: null }
    return ok(result, passed ? 'ok' : '人机验证未通过')
  }),

  /**
   * ACC-06 免密登录:只认 ACC-02 下发的 verifyToken;无效票据按契约统一 401 + 2001
   * (真实后端不区分「账户不存在 / 已冻结 / 票据已消费」,mock 同样只给一个码)。
   */
  http.post(apiPattern('/acc/auth/login'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const body = (await request.json()) as LoginBody
    if (body.captchaToken !== VERIFY_TOKEN) {
      return fail(2001, '登录因子无效:人机验证凭证无效或已消费')
    }
    const session: SessionView = {
      accessToken: MOCK_ACCESS_TOKEN,
      tokenType: 'Bearer',
      expiresIn: 900,
      accountId: ACCOUNT_ID,
      role: 'CONSUMER',
      mfa: false,
    }
    return ok(session)
  }),

  /**
   * ACC-17 监管端资金流水审计(openspec/changes/add-supervise-workbench-page 任务 4.1):
   * 契约 query 的 `reconcileStatus` / `from` / `to` 真正参与过滤,`page` / `pageSize` 照常切页,
   * `total` 是过滤后的全量条数。工作台「资金待对账」卡按 design.md D2 以
   * `page=1&pageSize=1&reconcileStatus=PENDING` 读 `total`,与 R-11 落地页同端点同参数,
   * 计数可复现。
   */
  http.get(apiPattern('/acc/funds/audit'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    // 契约 `reconcileStatus` 只声明三个枚举,枚举外取值与真实后端一致回 1003;
    // 缺省 / 空白仍表示「不筛选」,不能误判成非法
    const rawStatus = queryParam(new URL(request.url), 'reconcileStatus')
    if (rawStatus !== null && !isReconcileStatus(rawStatus)) {
      return fail(1003, `对账状态不合法:${rawStatus}`)
    }

    const page: FundsAuditFlowPage = paginate(filterFundsAudit(FUNDS_AUDIT_FLOWS, request), request)
    return ok(page)
  }),
]