/**
 * P-07 快捷操作卡取数与状态（任务 3.1；design.md D6：进入助手页拉一次 AS-7，按角色渲染）。
 *
 * 契约来源：`services/assist/docs/openapi.yaml` 的 `GET /assist/quick-actions` → `QuickActionsResult`
 * （`actions[]`，每项 `QuickAction` = `key` / `label` / `intent` / 可选 `icon`）。
 *
 * 「按角色」由服务端判定：契约写明「按登录角色返回可用意图卡（角色不可用的卡片不下发）」。
 * 因此端侧不传角色、不按角色二次过滤、也不缓存上一次角色的卡片——页面只渲染本次下发的这一组，
 * 换角色进入时自然看不到其他角色的操作项（spec「快捷操作 MUST 按登录角色取用，MUST NOT 跨角色下发」）。
 * 契约没有「角色 → 卡片」的映射表，端侧 MUST NOT 自建一张（自建即等于跨角色下发）。
 *
 * 「失败只降级本区」：装载失败只把本区状态落 `error` 并保留重试入口，
 * 对话区（`assistant-chat.ts`）的状态与收发都不受影响（spec「推荐失败不影响对话」）。
 */

import { ref } from 'vue'
import type { Ref } from 'vue'
import type { ApiErrorKind, assist } from '@minsheng/api-client'
import { describeRequestError, request } from '../../request'

/** 契约 `GET /assist/quick-actions` 的成功数据（`QuickActionsResult`） */
export type QuickActionsResult = Awaited<ReturnType<typeof assist.listQuickActions>>

/** 契约 `QuickAction`：卡片唯一键 / 卡片文案 / 点击后执行的意图键 / 可选图标标识 */
export type QuickAction = QuickActionsResult['actions'][number]

/** 快捷卡接口路径（`services/assist/docs/openapi.yaml`） */
export const QUICK_ACTIONS_PATH = '/assist/quick-actions'

/**
 * 本区状态：
 * - `loading` 进入页面的一次请求在途；
 * - `ready` 已取到列表（含空列表，空列表由页面不渲染，契约未规定空态文案）；
 * - `error` 取数失败，只降级本区。
 */
export type QuickActionsState = 'loading' | 'ready' | 'error'

/** 错误态两档（与 `DataState.errorKind` 同集）：网络类与其余 */
export type QuickActionsErrorKind = 'network' | 'service'

/** 一次 `GET /assist/quick-actions`：角色由登录态决定，本请求无参数 */
export const requestQuickActions = (): Promise<QuickActionsResult> =>
  request<QuickActionsResult>(QUICK_ACTIONS_PATH, { method: 'GET' })

/** 错误分类与文案都取自 `describeRequestError`，本模块不造第二份文案表 */
const toErrorKind = (kind: ApiErrorKind): QuickActionsErrorKind =>
  kind === 'network' || kind === 'timeout' ? 'network' : 'service'

/** 快捷操作卡区块：页面只读这几个 ref 并调用 `load` */
export interface QuickActionsSection {
  readonly state: Ref<QuickActionsState>
  readonly actions: Ref<readonly QuickAction[]>
  readonly errorKind: Ref<QuickActionsErrorKind | null>
  readonly errorMessage: Ref<string | null>
  /** 重新装载本区（进入页面时调一次，失败后由「重新加载」调） */
  readonly load: () => Promise<void>
}

/** 构造本区状态机；`fetchActions` 缺省走统一请求出口，单测注入替身即可不起网络 */
export const useQuickActions = (
  fetchActions: () => Promise<QuickActionsResult> = requestQuickActions,
): QuickActionsSection => {
  const state = ref<QuickActionsState>('loading')
  const actions = ref<readonly QuickAction[]>([]) as Ref<readonly QuickAction[]>
  const errorKind = ref<QuickActionsErrorKind | null>(null)
  const errorMessage = ref<string | null>(null)

  const load = async (): Promise<void> => {
    state.value = 'loading'
    errorKind.value = null
    errorMessage.value = null
    try {
      const result = await fetchActions()
      // 只取契约字段；`actions` 在生成物里是必填数组，防御空值但不补造卡片
      actions.value = Array.isArray(result.actions) ? result.actions : []
      state.value = 'ready'
    } catch (cause) {
      const copy = describeRequestError(cause)
      // 失败清空本区卡片：不把上一角色的卡片留在页面上（不跨角色下发）
      actions.value = []
      errorKind.value = toErrorKind(copy.kind)
      errorMessage.value = copy.message
      state.value = 'error'
    }
  }

  return { state, actions, errorKind, errorMessage, load }
}