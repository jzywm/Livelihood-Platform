/**
 * 首页两个数据区的取数与状态(P-02;父 agent R8:逻辑放 `.ts`,`.vue` 只做装配)。
 *
 * 数据面只有 2 个接口(design.md D7 / proposal):
 * - 账户区:`GET /acc/me`                → `Account`(脱敏);
 * - 红黑榜摘要卡:`GET /cred/redblack`    → `RedBlackPage`(入参 `page=1&pageSize=5&listType=RED&type=MERCHANT`)。
 * 首页没有「今日提醒」卡,也不设替代数据源(design D7):本文件不定义第三个数据区。
 *
 * 四态与隔离口径:
 * - 两个数据区各持一份状态、各自 `load()`、各自重试,互不 `await` 对方;
 *   一个失败只把自己的状态改成 `error`,另一个照常 `ready`(spec「卡片故障互相隔离」);
 * - 错误分类只来自 `describeRequestError`(父 agent R8):其 `kind` 为 `network` / `timeout` 时
 *   归到四态容器的 `network`,其余(http / business / forbidden / unauthenticated / rate-limited)
 *   归到 `service`;文案直接用它的 `message`,页面不自拟第二份文案表;
 * - 取数只经 `src/request` 的统一出口,本文件不出现 `uni.request`。
 *
 * 契约字段只取用到的子集,不新增契约外字段:
 * - `Account`:`role` / `realNameStatus` / `mobile`;
 * - `RedBlackItem`:`subjectId` / `name` / `subjectType` / `score` / `listType` / `reason`。
 */

import { ref } from 'vue'
import type { Ref } from 'vue'
import type { ApiErrorKind } from '@minsheng/api-client'
import type { acc, cred } from '@minsheng/api-client/src/generated'
import { describeRequestError, request } from '../../request'

/** 契约生成物里的账户视图(`services/acc/docs/openapi.yaml` 的 `Account`) */
export type Account = acc.components['schemas']['Account']

/** 契约生成物里的红黑榜条目(`services/cred/docs/openapi.yaml` 的 `RedBlackItem`) */
export type RedBlackItem = cred.components['schemas']['RedBlackItem']

/** 契约生成物里的红黑榜分页(`RedBlackPage`,继承 `PageResult`) */
export type RedBlackPage = cred.components['schemas']['RedBlackPage']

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

/** 首页两个数据区的组合:两区各自持有状态与重试入口 */
export interface HomeSections {
  readonly account: HomeSection<AccountSummary>
  readonly redBlack: HomeSection<readonly RedBlackSummary[]>
}

/** 创建首页两个独立数据区(不自动装载;由页面在 `onMounted` 触发) */
export const createHomeSections = (): HomeSections => ({
  account: createAccountSection(),
  redBlack: createRedBlackSection(),
})

/**
 * 同时装载两个数据区:用 `allSettled` 而不是 `all`,保证任一失败不打断另一个;
 * 两个 `load()` 内部已各自兜住异常,因此本函数不会 reject。
 */
export const loadHomeSections = async (sections: HomeSections): Promise<void> => {
  await Promise.allSettled([sections.account.load(), sections.redBlack.load()])
}

/** 取一个数据区的模板快照(computed 内调用,保持响应式) */
export const toSectionView = <T>(section: HomeSection<T>): HomeSectionView<T> => ({
  state: section.state.value,
  data: section.data.value,
  errorKind: section.errorKind.value,
  errorMessage: section.errorMessage.value,
})
