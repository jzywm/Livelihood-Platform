/**
 * acc 联调 handler:登录三接口 + `/acc/me` + 监管资金流水审计列表。
 *
 * 登录三接口(openspec 变更 `add-frontend-home-first-screen` 任务 2.3):
 * 登录链路依赖 ACC-01 / ACC-02 / ACC-06。本地未起 ACC 后端时登录会一律失败,首页仍然看不见
 * ——故由既有联调通道承接这三个端点,让「取图 → 校验 → 登录 → 写会话 → 回跳」在**无后端**
 * 时也能走通。
 *
 * 角色切换与 `GET /acc/me`(openspec 变更 `unblock-pc-crawl-and-fix-category-filter` 任务 3.1 / 3.2,
 * design.md D3 / D4):
 * - 登录把 `role` 从死值改成**按手机号取**(`ROLE_BY_MOBILE`),演示身份才有入口:
 *   经营端 6 页 / 监管端 5 页此前在浏览器里根本到不了(BUG-06);
 * - 登录同时写模块级 `currentAccount`(会话角色 + 脱敏资料),`/acc/me` 只读它;
 * - `/acc/me` 只回契约 `Account` 声明的七个字段,`merchantId` 不在契约里(P-58 未定档),
 *   宁可少一个字段也不造字段;
 * - 未登录(`currentAccount === null`)时 `/acc/me` 回 **401 语义**,不凭空给一个默认账户:
 *   否则「刷新掉线(令牌只驻内存)」这条既有设计会被 mock 掩盖(design.md D5、Risks)。
 *   401 的写法沿用本目录既有口径 —— HTTP 200 + 业务码 2001(`envelope.ts` 文件头:
 *   传输层信封优先于 HTTP 状态,`2001` 由 `request()` 归一为 `unauthenticated`),
 *   与 ACC-06 无效票据同款。
 *
 * ACC-17 `GET /acc/funds/audit`(openspec/changes/add-supervise-workbench-page 任务 4.1):
 * 监管工作台的「资金待对账」卡与 R-11 落地页用同一端点、同一筛选参数,按 design.md D2
 * 以 `page=1&pageSize=1` 读 `total`(不新增统计端点),卡片数字才能等于落地页首屏总数。
 * 它只在本地起前端联调时生效(VITE_MSW_ENABLED),真实联调关掉 MSW 后仍直连网关。
 *
 * 边界(必须与真实后端区分开):
 * - 只承接**这五个端点**,其余 /acc/* 请求仍按 `onUnhandledRequest: 'bypass'` 直连网关
 *   (acc 是已有后端的服务,联调通道不得抢走它的职责,见 `handlers/fallback.ts` 文件头);
 * - 假数据只在本目录出现,页面组件不得内置(design.md D4 硬约束);
 * - **mock 能登录 ≠ 联调通过**:真实语义(限流、验证码过期、一次性票据消费、token 轮换)
 *   仍由 ACC 后端决定,mock 只保证「结构合法 + 闭环可走通」;
 * - 审计流水样本放在 `mocks/fixtures/supervise-workbench.ts`,与计数用例共用一份数据。
 *
 * 契约字段名逐字取自生成物(`packages/api-client/src/generated/acc.d.ts`):
 * - `CaptchaChallenge`:captchaId / type / image / backgroundImage / sliderImage / expireAt
 *   (IMAGE 用 `image`、SLIDER 用 `backgroundImage`,按 type 互斥);
 * - `CaptchaVerifyResult`:success / verifyToken;
 * - `LoginRequest`:mobile / captchaToken;`SessionView`:accessToken / tokenType / expiresIn /
 *   accountId / role / mfa(长 token refresh 仅经 Set-Cookie,不在响应体内,故 mock 也不返回它)。
 *
 * 形状自证:`MockData<…>` / `MockBody<…>` 注解(见 `mocks/types.ts`)让结构不合法在
 * `pnpm typecheck` 阶段直接失败;运行期断言见 `handlers.test.ts`。
 */
import { http } from 'msw'
import type { acc } from '@minsheng/api-client'
import { Role } from '@minsheng/shared'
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
/** `/acc/me` 的响应体:契约 `Account` 的七个字段(生成物里 mobile / realName / createdAt 为可选) */
type Account = MockData<Paths, '/acc/me', 'get'>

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
 * 演示身份的手机号 → 角色(design.md D3)。
 *
 * 只用于本地联调选择演示身份,**不进入任何生产代码路径**:`mocks/**` 只在
 * `import.meta.env.DEV && __MSW_ENABLED__` 时被动态 import(`main.tsx`),生产构建整段被摇掉。
 * 键就是这三个号码;未知号码回落 `CONSUMER`,保持既有演示行为的连续性(R4)。
 * 取值一律用 `@minsheng/shared` 的 `Role` 字面量,不在这里另立枚举(R1)。
 */
const ROLE_BY_MOBILE: Readonly<Record<string, Role>> = {
  '13800001111': Role.CONSUMER,
  '13800002222': Role.MERCHANT,
  '13800003333': Role.REGULATOR,
}

/**
 * 按手机号取角色。
 *
 * 多一步 `hasOwnProperty` 而不是裸索引:`__proto__` / `constructor` 这类原型键在裸索引下
 * 会取到原型链上的值(非 Role),等于让外部输入冒充角色写进会话。未命中一律回落 `CONSUMER`。
 */
const roleForMobile = (mobile: string): Role => {
  const mapped = Object.prototype.hasOwnProperty.call(ROLE_BY_MOBILE, mobile)
    ? ROLE_BY_MOBILE[mobile]
    : undefined
  return mapped ?? Role.CONSUMER
}

/** 手机号脱敏:契约 description 要求 `138****8000` 这种形态,不把完整号码回给页面 */
const maskMobile = (mobile: string): string =>
  mobile.length >= 7 ? `${mobile.slice(0, 3)}****${mobile.slice(-4)}` : '****'

/** 演示账户的脱敏姓名(与契约 `realName` 的示例形态 `张*三` 同口径) */
const MOCK_REAL_NAME = '张*三'

/** 演示账户创建时间(固定值:页面快照与用例可复现,不用 `Date.now()`) */
const ACCOUNT_CREATED_AT = '2026-01-15T10:30:00Z'

/**
 * 当前登录账户(design.md D3:模块级可变量,登录时按号码覆盖,`/acc/me` 读取)。
 *
 * 初值 `null` 就是「未登录」:`/acc/me` 据此回 401 语义,而不是凭空造一个默认账户 ——
 * 令牌只驻内存、刷新即掉线是既有设计(design.md D5),mock 若兜一个默认账户,
 * 这条真实约束在本地就再也演示不出来(R3)。
 */
let currentAccount: Required<Account> | null = null

/**
 * 登录成功后构造 `/acc/me` 的读模型:契约 `Account` 的七个字段。
 *
 * `merchantId` 不在契约里(P-58 未定档),这里**不造**(R2)—— 造了等于把假契约写进 mock,
 * 后续联调会误以为字段已存在。`realNameStatus` / `walletStatus` 的取值由 `Account` 类型约束
 * (生成物 `RealNameStatus` / `WalletStatus`),枚举漂移会直接 `pnpm typecheck` 红(R1)。
 */
const accountFor = (mobile: string, role: Role): Required<Account> => ({
  accountId: ACCOUNT_ID,
  role,
  realNameStatus: 'REALNAMED',
  walletStatus: 'ACTIVE',
  mobile: maskMobile(mobile),
  realName: MOCK_REAL_NAME,
  createdAt: ACCOUNT_CREATED_AT,
})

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
      // 契约分工:image 只服务 IMAGE 图形验证码;backgroundImage / sliderImage
      // 只服务 SLIDER 滑块。IMAGE 请求不再把图形码塞进 backgroundImage。
      ...(requested === 'IMAGE' ? { image: CAPTCHA_IMAGE } : {}),
      backgroundImage: requested === 'IMAGE' ? null : CAPTCHA_IMAGE,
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
   *
   * 角色按手机号取(design.md D3),并把本次登录的账户写进模块级 `currentAccount`:
   * 会话里的 `role` 与 `/acc/me` 的 `role` 因此永远同源,页面不必自己编造身份。
   */
  http.post(apiPattern('/acc/auth/login'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const body = (await request.json()) as LoginBody
    if (body.captchaToken !== VERIFY_TOKEN) {
      return fail(2001, '登录因子无效:人机验证凭证无效或已消费')
    }
    const role = roleForMobile(body.mobile)
    currentAccount = accountFor(body.mobile, role)
    const session: SessionView = {
      accessToken: MOCK_ACCESS_TOKEN,
      tokenType: 'Bearer',
      expiresIn: 900,
      accountId: ACCOUNT_ID,
      role,
      mfa: false,
    }
    return ok(session)
  }),

  /**
   * ACC-09 当前用户(`GET /acc/me`,openspec/changes/unblock-pc-crawl-and-fix-category-filter
   * 任务 3.2,design.md D4):只回契约 `Account` 的七个字段,`role` 与最近一次登录一致。
   *
   * - 已登录:回 `currentAccount`(登录时写入的读模型);
   * - 未登录:`currentAccount === null` → 401 语义(HTTP 200 + 2001,口径见文件头与
   *   `envelope.ts`),**不**返回默认账户。这样 `useAccountProfile` 的「401 → 交请求层
   *   清理会话」分支在本地仍可被触发,不会被 mock 掩盖。
   */
  http.get(apiPattern('/acc/me'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    if (currentAccount === null) {
      return fail(2001, '未登录或登录已过期')
    }
    return ok(currentAccount)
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
