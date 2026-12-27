/**
 * 首页数据区的取数与状态(P-02;父 agent R8:逻辑放 `.ts`,`.vue` 只做装配)。
 *
 * 数据面(design.md D7 / proposal + add-personalized-recommendation 8.1~8.3):
 * - 账户区:`GET /acc/me`                → `Account`(脱敏);
 * - 红黑榜摘要卡:`GET /cred/redblack`    → `RedBlackPage`(入参 `page=1&pageSize=5&listType=RED&type=MERCHANT`);
 * - 「为你推荐」:`POST /assist/recommend` → `RecommendResult`(v1.2.0 的 `mode` / `degraded` /
 *   `demo` / `personalized` 为本地扩展读取,生成物暂未收录这些字段,不改契约与生成物)。
 * 首页仍没有「今日提醒」卡,也不设替代数据源(design D7)。
 *
 * 四态与隔离口径:
 * - 三个数据区各持一份状态、各自 `load()`、各自重试,互不 `await` 对方;
 *   一个失败只把自己的状态改成 `error`,其余照常 `ready`(spec「卡片故障互相隔离」);
 * - 错误分类只来自 `describeRequestError`(父 agent R8):其 `kind` 为 `network` / `timeout` 时
 *   归到四态容器的 `network`,其余(http / business / forbidden / unauthenticated / rate-limited)
 *   归到 `service`;文案直接用它的 `message`,页面不自拟第二份文案表;
 * - 取数只经 `src/request` 的统一出口,本文件不出现 `uni.request`。
 *
 * 契约字段只取用到的子集,不新增契约外字段:
 * - `Account`:`role` / `realNameStatus` / `mobile`;
 * - `RedBlackItem`:`subjectId` / `name` / `subjectType` / `score` / `listType` / `reason`;
 * - `RecommendResult`:`candidates` / `insufficient` / `notice` / `mode` / `degraded` /
 *   `demo` / `personalized`;`Candidate`:`itemId` / `name` / `category` / `price` /
 *   `creditScore` / `traceComplete` / `reviewRate` / `reasons`。
 *
 * 「为你推荐」的端侧口径(任务 8.1~8.3):
 * - 候选顺序就是服务端规则排序结果,端侧不重排、不截断;`reasons` 原样上屏;
 * - `demo=true` 时每卡展示「演示数据」标;
 * - 未登录或 `degraded=profile_missing` 且 `mode=GENERAL` 时展示「完善画像」引导;
 * - `degraded=page_fallback`(候选源整体失败/候选为空)按错误态处理,不伪造候选;
 * - 每次 `load()` 都重新请求并重新应用响应里的 `mode`,关闭个性化后下一次请求即时回退通用结果,
 *   无需重建数据区或重启会话。
 */

import { ref } from 'vue'
import type { Ref } from 'vue'
import type { ApiErrorKind, acc, assist, cred } from '@minsheng/api-client'
import { describeRequestError, request } from '../../request'
import { readSession } from '../../session'

/** 契约生成物里的账户视图(`services/acc/docs/openapi.yaml` 的 `Account`) */
export type Account = acc.components['schemas']['Account']

/** 契约生成物里的红黑榜条目(`services/cred/docs/openapi.yaml` 的 `RedBlackItem`) */
export type RedBlackItem = cred.components['schemas']['RedBlackItem']

/** 契约生成物里的红黑榜分页(`RedBlackPage`,继承 `PageResult`) */
export type RedBlackPage = cred.components['schemas']['RedBlackPage']

/** 契约生成物里的推荐响应(`RecommendResult`;v1.2.0 新增字段见下方 `RecommendContractResult`) */
type RecommendResultBase = Awaited<ReturnType<typeof assist.recommend>>

/**
 * 契约 v1.2.0 的 `RecommendResult` 完整形状:生成物尚未收录 `mode` / `degraded` /
 * `demo` / `personalized`(契约与生成物缺口已回报,不在本批次自行改生成物)。
 * 只在读取端点响应时以可选字段扩展,缺省时按旧口径(通用、非演示)处理。
 */
export type RecommendContractResult = RecommendResultBase & {
  readonly mode?: 'PERSONALIZED' | 'GENERAL'
  readonly degraded?:
    | 'page_fallback'
    | 'llm'
    | 'profile_missing'
    | 'personalization_off'
    | 'insufficient'
    | null
  readonly demo?: boolean
  readonly personalized?: boolean
}

/** 规范化后的推荐模式:`PERSONALIZED`(已启用画像权重)或 `GENERAL`(仅通用规则) */
export type RecommendMode = 'PERSONALIZED' | 'GENERAL'

/** 契约 `degraded` 的五级降级来源码;未降级为 `null` */
export type RecommendDegraded =
  | 'page_fallback'
  | 'llm'
  | 'profile_missing'
  | 'personalization_off'
  | 'insufficient'

/** 一条推荐候选(契约 `Candidate`) */
export type RecommendCandidate = RecommendResultBase['candidates'][number]

/** 「为你推荐」区的规范化结果:契约字段原样保留,只补端侧读取时需要的缺省值 */
export interface RecommendResult {
  readonly candidates: readonly RecommendCandidate[]
  readonly insufficient: boolean
  readonly notice: string | null
  readonly mode: RecommendMode
  readonly degraded: RecommendDegraded | null
  readonly demo: boolean
  readonly personalized: boolean
}

/** 「为你推荐」区的状态:在四态基础上单独区分「候选不足」 */
export type RecommendState = 'loading' | 'ready' | 'empty' | 'insufficient' | 'error'

/** 四态容器 `DataState` 的状态名(加载 / 就绪 / 空 / 错误) */
export type HomeSectionState = 'loading' | 'ready' | 'empty' | 'error'

/** 错误态的两档:网络类与其余(服务类),与 `DataState.errorKind` 同集 */
export type HomeErrorKind = 'network' | 'service'

/** 账户区视图模型:只保留页面要展示的契约字段 */
export interface AccountSummary {
  readonly role: Account['role']
  readonly realNameStatus: Account['realNameStatus']
  readonly mobile: string | null
}

/** 红黑榜摘要行:只保留契约内字段,不新增契约外字段 */
export interface RedBlackSummary {
  readonly subjectId: string
  readonly name: string
  readonly subjectType: RedBlackItem['subjectType']
  readonly score: number
  readonly listType: RedBlackItem['listType']
  readonly reason: string | null
}

/** 账户区接口路径(`services/acc/docs/openapi.yaml`) */
export const ACCOUNT_PATH = '/acc/me'

/** 红黑榜接口路径(`services/cred/docs/openapi.yaml`) */
export const RED_BLACK_PATH = '/cred/redblack'

/**
 * 首页红黑榜摘要卡的查询参数(docs/02 §三):
 * `page=1&pageSize=5&listType=RED&type=MERCHANT`。
 * 只使用契约内参数,不传「本周 / 附近」等契约外参数(那类文案联调口径未定)。
 */
export const RED_BLACK_SUMMARY_QUERY = {
  page: 1,
  pageSize: 5,
  listType: 'RED',
  type: 'MERCHANT',
} as const

/** 「为你推荐」接口路径(`services/assist/docs/openapi.yaml` 的 `POST /assist/recommend`) */
export const RECOMMEND_PATH = '/assist/recommend'

/**
 * 首页推荐请求体:契约 `RecommendRequest.trustedOnly` 必填(默认 false)。
 * 首页没有「只看放心供应商」筛选项,固定走默认口径 `trustedOnly=false`。
 */
export const RECOMMEND_REQUEST_BODY = { trustedOnly: false } as const

/** 推荐区加载态文案(契约未定义,页面级提示语) */
export const RECOMMEND_LOADING_TEXT = '正在加载推荐'

/** 推荐区空态文案(服务端成功返回 0 条且非候选不足) */
export const RECOMMEND_EMPTY_TEXT = '暂无推荐内容'

/** 候选不足且契约未给 `notice` 时的如实提示 */
export const RECOMMEND_INSUFFICIENT_TEXT = '当前没有符合条件的推荐'

/** 候选来自演示目录时的逐卡标注 */
export const RECOMMEND_DEMO_TEXT = '演示数据'

/** `degraded=page_fallback` 且契约未给 `notice` 时的错误文案 */
export const RECOMMEND_ERROR_FALLBACK = '推荐服务暂不可用，请稍后重试'

/** 未登录 / 缺画像时的引导按钮文案 */
export const RECOMMEND_GUIDE_TEXT = '完善画像'

/** `mode` 的页面展示文案 */
export const RECOMMEND_MODE_LABEL: Readonly<Record<RecommendMode, string>> = {
  PERSONALIZED: '个性化推荐',
  GENERAL: '通用推荐',
}

/** 一个数据区的可观察状态:三个 ref 分别对应 DataState 的 state / errorKind / 错误文案 */
export interface HomeSection<T> {
  readonly state: Ref<HomeSectionState>
  readonly data: Ref<T | null>
  readonly errorKind: Ref<HomeErrorKind | null>
  readonly errorMessage: Ref<string | null>
  /** 重新装载本区(只影响本区状态) */
  readonly load: () => Promise<void>
}

/** 交给 `.vue` 装配的只读快照(computed 每次重算,模板直接读) */
export interface HomeSectionView<T> {
  readonly state: HomeSectionState
  readonly data: T | null
  readonly errorKind: HomeErrorKind | null
  readonly errorMessage: string | null
}

/** 把 `ApiErrorKind` 归到 DataState 的两档;文案仍由 `describeRequestError` 给出 */
export const toHomeErrorKind = (kind: ApiErrorKind): HomeErrorKind =>
  kind === 'network' || kind === 'timeout' ? 'network' : 'service'

/** 契约条目 → 页面摘要行:字段一一对应,`reason` 缺省按无(none)处理 */
export const toRedBlackSummary = (item: RedBlackItem): RedBlackSummary => ({
  subjectId: item.subjectId,
  name: item.name,
  subjectType: item.subjectType,
  score: item.score,
  listType: item.listType,
  reason: item.reason ?? null,
})

/** 取账户视图:只映射契约内、页面要展示的字段 */
const fetchAccountSummary = async (): Promise<AccountSummary> => {
  const account = await request<Account>(ACCOUNT_PATH)
  return {
    role: account.role,
    realNameStatus: account.realNameStatus,
    mobile: account.mobile ?? null,
  }
}

/** 取红黑榜首屏摘要:只取 `list`,缺省按空数组(`list` 在生成物里可选) */
const fetchRedBlackSummary = async (): Promise<readonly RedBlackSummary[]> => {
  const page = await request<RedBlackPage>(RED_BLACK_PATH, { query: RED_BLACK_SUMMARY_QUERY })
  return (page.list ?? []).map(toRedBlackSummary)
}

/**
 * 构造一个独立数据区:装载前转 loading,成功后按「空判定」落 ready / empty,
 * 失败时把 `describeRequestError` 的分类与文案写进本区,绝不影响另一个区。
 */
const createSection = <T>(
  loadData: () => Promise<T | null>,
  isEmpty: (data: T) => boolean,
): HomeSection<T> => {
  const state = ref<HomeSectionState>('loading')
  const data = ref<T | null>(null) as Ref<T | null>
  const errorKind = ref<HomeErrorKind | null>(null)
  const errorMessage = ref<string | null>(null)

  const load = async (): Promise<void> => {
    state.value = 'loading'
    errorKind.value = null
    errorMessage.value = null
    try {
      const next = await loadData()
      data.value = next
      state.value = next === null || isEmpty(next) ? 'empty' : 'ready'
    } catch (error) {
      const copy = describeRequestError(error)
      data.value = null
      errorKind.value = toHomeErrorKind(copy.kind)
      errorMessage.value = copy.message
      state.value = 'error'
    }
  }

  return { state, data, errorKind, errorMessage, load }
}

/** 账户区数据区(`GET /acc/me`);账户对象必返回,故没有空态判定 */
export const createAccountSection = (): HomeSection<AccountSummary> =>
  createSection(fetchAccountSummary, () => false)

/** 红黑榜摘要卡数据区(`GET /cred/redblack`);`list` 为空是空态,不是错误态 */
export const createRedBlackSection = (): HomeSection<readonly RedBlackSummary[]> =>
  createSection(fetchRedBlackSummary, (items) => items.length === 0)

/** 取「为你推荐」原始响应:`POST /assist/recommend`,请求体只带契约内 `trustedOnly=false` */
const fetchRecommendResult = (): Promise<RecommendContractResult> =>
  request<RecommendContractResult>(RECOMMEND_PATH, {
    method: 'POST',
    body: RECOMMEND_REQUEST_BODY,
  })

const isDegradedCode = (value: unknown): value is RecommendDegraded =>
  value === 'page_fallback' ||
  value === 'llm' ||
  value === 'profile_missing' ||
  value === 'personalization_off' ||
  value === 'insufficient'

/**
 * 把契约响应规范化为页面模型:
 * - `candidates` 缺省/非数组时按空数组(防御旧生成物与坏响应,不抛错);
 * - `mode` 只认 `PERSONALIZED`,其余(缺省/未知值)按 `GENERAL`;
 * - `notice` 空白按未提供处理;`demo` 严格 `=== true`;
 * - 端侧不排序、不过滤、不截断候选,顺序与条数保持服务端返回。
 */
export const normalizeRecommendResult = (raw: RecommendContractResult): RecommendResult => {
  const candidates: readonly RecommendCandidate[] = Array.isArray(raw.candidates)
    ? raw.candidates
    : []
  const mode: RecommendMode = raw.mode === 'PERSONALIZED' ? 'PERSONALIZED' : 'GENERAL'
  const notice =
    typeof raw.notice === 'string' && raw.notice.trim() !== '' ? raw.notice : null
  return {
    candidates,
    insufficient: raw.insufficient === true,
    notice,
    mode,
    degraded: isDegradedCode(raw.degraded) ? raw.degraded : null,
    demo: raw.demo === true,
    personalized: raw.personalized === true || mode === 'PERSONALIZED',
  }
}

/** 「为你推荐」数据区:可观察状态与重新装载入口(独立于账户区与红黑榜区) */
export interface RecommendSection {
  readonly state: Ref<RecommendState>
  readonly data: Ref<RecommendResult | null>
  readonly errorKind: Ref<HomeErrorKind | null>
  readonly errorMessage: Ref<string | null>
  /** 本次请求发起时本地是否存在会话(未登录时展示通用结果 + 完善画像引导) */
  readonly loggedIn: Ref<boolean>
  /** 是否展示「完善画像」引导(未登录,或已登录但画像缺失的通用结果) */
  readonly showProfileGuide: Ref<boolean>
  readonly load: () => Promise<void>
}

/** 交给 `.vue` 装配的「为你推荐」快照 */
export interface RecommendSectionView {
  readonly state: RecommendState
  readonly data: RecommendResult | null
  readonly errorKind: HomeErrorKind | null
  readonly errorMessage: string | null
  readonly loggedIn: boolean
  readonly showProfileGuide: boolean
}

/**
 * 创建「为你推荐」数据区:
 * - 装载时先读本地会话判定登录态,再发请求(未登录也发请求以拿到服务端通用结果);
 * - `degraded=page_fallback` 是结构化失败信号(候选源整体失败、候选为空),按错误态处理;
 * - 0 候选且 `insufficient=false` → `empty`;`insufficient=true` → `insufficient`;
 *   其余 → `ready`(候选顺序原样);
 * - 每次 `load()` 都重新请求并重新应用响应 `mode`,个性化开关在服务端关闭后下一次请求即时回退;
 * - 失败只写本区状态,不抛出、不影响账户区与红黑榜区。
 */
export const createRecommendSection = (
  loadRaw: () => Promise<RecommendContractResult> = fetchRecommendResult,
): RecommendSection => {
  const state = ref<RecommendState>('loading')
  const data = ref<RecommendResult | null>(null)
  const errorKind = ref<HomeErrorKind | null>(null)
  const errorMessage = ref<string | null>(null)
  const loggedIn = ref(false)
  const showProfileGuide = ref(false)

  const load = async (): Promise<void> => {
    state.value = 'loading'
    data.value = null
    errorKind.value = null
    errorMessage.value = null
    const loggedInNow = readSession() !== null
    loggedIn.value = loggedInNow
    showProfileGuide.value = !loggedInNow
    try {
      const raw = await loadRaw()
      if (raw.degraded === 'page_fallback') {
        data.value = null
        errorKind.value = 'service'
        errorMessage.value =
          typeof raw.notice === 'string' && raw.notice.trim() !== ''
            ? raw.notice
            : RECOMMEND_ERROR_FALLBACK
        state.value = 'error'
        return
      }
      const result = normalizeRecommendResult(raw)
      data.value = result
      if (result.candidates.length === 0 && !result.insufficient) {
        state.value = 'empty'
      } else if (result.insufficient) {
        state.value = 'insufficient'
      } else {
        state.value = 'ready'
      }
      showProfileGuide.value =
        result.mode === 'GENERAL' && (result.degraded === 'profile_missing' || !loggedInNow)
    } catch (error) {
      const copy = describeRequestError(error)
      data.value = null
      errorKind.value = toHomeErrorKind(copy.kind)
      errorMessage.value = copy.message
      state.value = 'error'
    }
  }

  return { state, data, errorKind, errorMessage, loggedIn, showProfileGuide, load }
}

/** 取「为你推荐」区的模板快照(computed 内调用,保持响应式) */
export const toRecommendView = (section: RecommendSection): RecommendSectionView => ({
  state: section.state.value,
  data: section.data.value,
  errorKind: section.errorKind.value,
  errorMessage: section.errorMessage.value,
  loggedIn: section.loggedIn.value,
  showProfileGuide: section.showProfileGuide.value,
})

/** 首页三个数据区的组合:三区各自持有状态与重试入口 */
export interface HomeSections {
  readonly account: HomeSection<AccountSummary>
  readonly redBlack: HomeSection<readonly RedBlackSummary[]>
  readonly recommend: RecommendSection
}

/** 创建首页三个独立数据区(不自动装载;由页面在 `onLoad` 触发) */
export const createHomeSections = (): HomeSections => ({
  account: createAccountSection(),
  redBlack: createRedBlackSection(),
  recommend: createRecommendSection(),
})

/**
 * 同时装载三个数据区:用 `allSettled` 而不是 `all`,保证任一失败不打断其余两个;
 * 三个 `load()` 内部已各自兜住异常,因此本函数不会 reject。
 */
export const loadHomeSections = async (sections: HomeSections): Promise<void> => {
  await Promise.allSettled([
    sections.account.load(),
    sections.redBlack.load(),
    sections.recommend.load(),
  ])
}

/** 取一个数据区的模板快照(computed 内调用,保持响应式) */
export const toSectionView = <T>(section: HomeSection<T>): HomeSectionView<T> => ({
  state: section.state.value,
  data: section.data.value,
  errorKind: section.errorKind.value,
  errorMessage: section.errorMessage.value,
})
