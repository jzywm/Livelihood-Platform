/**
 * P-12 下单确认页 / P-11 秒杀建单共用的收货信息模块(任务 5.2)。
 *
 * 契约 `OrderCreateRequest` 的 `receiverName` / `receiverPhone` / `receiverAddress` 为**下单必填**,
 * 两个页面都要采集同一组三项,故取值、校验与本地留存收敛到这里,避免各页一套口径。
 *
 * 职责:
 * 1. 校验:`validateReceiver` 返回逐项错误 + trim 后的提交值;不通过时调用方 MUST NOT 提交,
 *    MUST NOT 以空值或臆造值补位;
 * 2. 输入事件取值:`readReceiverInputValue` 兼容小程序 `event.detail.value` 与 DOM `event.target.value`;
 * 3. 本地留存:`RECEIVER_STORAGE_KEY` 只存最近一次填写的三项,用于下次进入时预填;
 * 4. 表单状态机:`useReceiverForm` 把前三条接成 `model` / `validation` / `setReceiver` /
 *    `showErrors` / `reload`,页面(及其录入组件 `ReceiverForm.vue`)不再各写一套。
 *
 * 本地留存的边界(写给后续维护者):
 * - 只存 `receiverName` / `receiverPhone` / `receiverAddress` 三个字段的明文,便于用户复用上次填写;
 * - **不**存 token、用户 id、订单号、商品信息,也不写日志、不上报、不参与鉴权或价格计算;
 * - 读取失败 / 形态不符 / 非字符串时一律回空表单,不在端侧猜值;
 * - 设备本地存储可被同机其他小程序能力读取,敏感场景(如他人共用设备)由调用方决定是否调用
 *   `clearStoredReceiver` 清除。
 */

import { computed, ref } from 'vue'
import type { ComputedRef } from 'vue'
import { tryRuntime } from '../../runtime/uni'

/** 本地留存键名:`mp.<页面域>.receiver.<版本>`,版本变化时旧值自然失效 */
export const RECEIVER_STORAGE_KEY = 'mp.order.receiver.v1'

/** 收货信息三项的字段名(与契约 `OrderCreateRequest` 同名字段一一对应) */
export type ReceiverFieldKey = 'receiverName' | 'receiverPhone' | 'receiverAddress'

/** 收货信息表单值(提交前已去除首尾空白) */
export interface ReceiverFormValue {
  readonly receiverName: string
  readonly receiverPhone: string
  readonly receiverAddress: string
}

/** 逐项错误:null = 该项通过;非空字符串 = 就地提示文案 */
export type ReceiverFormErrors = Readonly<Record<ReceiverFieldKey, string | null>>

/** 三项都通过时的错误快照(模板未尝试提交前不展示错误) */
export const EMPTY_RECEIVER_ERRORS: ReceiverFormErrors = {
  receiverName: null,
  receiverPhone: null,
  receiverAddress: null,
}

/** 校验结果:带上已 trim 的表单值,提交只用这份值,不回读原始输入 */
export interface ReceiverValidation {
  readonly valid: boolean
  readonly errors: ReceiverFormErrors
  readonly value: ReceiverFormValue
}

/** 收货信息表单视图(供 P-12 / P-11 的录入组件渲染) */
export interface ReceiverFormView extends ReceiverFormValue {
  readonly errors: ReceiverFormErrors
  readonly valid: boolean
}

/** 空电话 / 空收货人的必填提示(与契约「三项必填」一一对应) */
export const RECEIVER_NAME_REQUIRED = '请填写收货人'
export const RECEIVER_PHONE_REQUIRED = '请填写联系电话'
export const RECEIVER_ADDRESS_REQUIRED = '请填写收货地址'
export const RECEIVER_PHONE_INVALID = '联系电话格式不正确（需 11 位手机号）'

/** 联系电话的基本格式:11 位大陆手机号(契约只给示例 13800138000,规则未定义更细口径) */
export const RECEIVER_PHONE_PATTERN = /^1[3-9]\d{9}$/

/** 本地留存值的最大长度:超长按截断读入,避免异常存储值撑破输入框 */
const STORAGE_TEXT_MAX = 256

const readText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

/** 空表单:每次进入页面未取到留存时的初始值,不预填任何默认收货信息 */
export const emptyReceiver = (): ReceiverFormValue => ({
  receiverName: '',
  receiverPhone: '',
  receiverAddress: '',
})

/**
 * 收货信息校验:三项必填,联系电话再做 11 位手机号的基本格式校验。
 * 只 trim 首尾空白,不做任何补全或默认值(MUST NOT 以空值或臆造值提交)。
 */
export const validateReceiver = (draft: Partial<ReceiverFormValue>): ReceiverValidation => {
  const receiverName = readText(draft.receiverName)
  const receiverPhone = readText(draft.receiverPhone)
  const receiverAddress = readText(draft.receiverAddress)

  const errors: ReceiverFormErrors = {
    receiverName: receiverName === '' ? RECEIVER_NAME_REQUIRED : null,
    receiverPhone:
      receiverPhone === ''
        ? RECEIVER_PHONE_REQUIRED
        : RECEIVER_PHONE_PATTERN.test(receiverPhone)
          ? null
          : RECEIVER_PHONE_INVALID,
    receiverAddress: receiverAddress === '' ? RECEIVER_ADDRESS_REQUIRED : null,
  }

  return {
    valid:
      errors.receiverName === null &&
      errors.receiverPhone === null &&
      errors.receiverAddress === null,
    errors,
    value: { receiverName, receiverPhone, receiverAddress },
  }
}

/**
 * 取输入框的当前值:小程序 `input` 事件是 `event.detail.value`,DOM 是 `event.target.value`;
 * 两种形态都兼容,其他形态一律按空串处理(不猜值)。
 */
export const readReceiverInputValue = (event: unknown): string => {
  if (typeof event === 'string') return event
  if (event === null || typeof event !== 'object') return ''
  const { detail, target } = event as {
    detail?: { value?: unknown }
    target?: { value?: unknown }
  }
  if (detail !== undefined && typeof detail.value === 'string') return detail.value
  if (target !== undefined && typeof target.value === 'string') return target.value
  return ''
}

/** 存储读写的最小接口(单测注入内存实现;运行时用 `createUniReceiverStorage`) */
export interface ReceiverStorage {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

/** 小程序 `uni` 存储能力的可见子集 */
interface UniStorageLike {
  getStorageSync?: (key: string) => unknown
  setStorageSync?: (key: string, value: unknown) => void
  removeStorageSync?: (key: string) => void
}

const readGlobalUni = (): UniStorageLike | null => {
  const candidate = tryRuntime<UniStorageLike>('pages/order/receiver')
  return candidate !== null && typeof candidate === 'object' ? (candidate as UniStorageLike) : null
}

/**
 * 运行时存储适配:小程序走 `uni.*StorageSync`;单测 / 非小程序环境拿不到 `uni` 时退化为
 * 不落盘的空实现(读永远为空、写静默丢弃),页面仍可正常使用。
 */
export const createUniReceiverStorage = (): ReceiverStorage => {
  const uniStorage = readGlobalUni()
  const usable =
    uniStorage !== null &&
    typeof uniStorage.getStorageSync === 'function' &&
    typeof uniStorage.setStorageSync === 'function'
  if (!usable) {
    return { get: () => null, set: () => {}, remove: () => {} }
  }
  return {
    get: (key) => {
      try {
        const value = uniStorage.getStorageSync?.(key)
        return typeof value === 'string' ? value : null
      } catch {
        return null
      }
    },
    set: (key, value) => {
      try {
        uniStorage.setStorageSync?.(key, value)
      } catch {
        // 存储不可用不影响下单:静默失败
      }
    },
    remove: (key) => {
      try {
        uniStorage.removeStorageSync?.(key)
      } catch {
        // 同上
      }
    },
  }
}

const clampText = (value: unknown): string => readText(value).slice(0, STORAGE_TEXT_MAX)

/** 读最近一次填写:JSON 解析失败、形态不符或非字符串字段一律回空,不在端侧猜值 */
export const loadStoredReceiver = (
  storage: ReceiverStorage = createUniReceiverStorage(),
): ReceiverFormValue => {
  const raw = storage.get(RECEIVER_STORAGE_KEY)
  if (raw === null) return emptyReceiver()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return emptyReceiver()
    const record = parsed as Record<string, unknown>
    return {
      receiverName: clampText(record.receiverName),
      receiverPhone: clampText(record.receiverPhone),
      receiverAddress: clampText(record.receiverAddress),
    }
  } catch {
    return emptyReceiver()
  }
}

/** 写最近一次填写:只落三个字段的明文,写入失败静默(不阻塞下单) */
export const saveStoredReceiver = (
  value: ReceiverFormValue,
  storage: ReceiverStorage = createUniReceiverStorage(),
): void => {
  storage.set(
    RECEIVER_STORAGE_KEY,
    JSON.stringify({
      receiverName: clampText(value.receiverName),
      receiverPhone: clampText(value.receiverPhone),
      receiverAddress: clampText(value.receiverAddress),
    }),
  )
}

/** 清除本地留存(共用设备等场景由调用方决定是否调用) */
export const clearStoredReceiver = (
  storage: ReceiverStorage = createUniReceiverStorage(),
): void => {
  storage.remove(RECEIVER_STORAGE_KEY)
}

/** 收货信息表单控制器:P-12 / P-11 各自页面接线只需这一个 composable */
export interface ReceiverFormController {
  /** 渲染用视图(值 + 逐项错误 + 是否整体通过) */
  readonly model: ComputedRef<ReceiverFormView>
  /** 提交前判定:valid=false 时 MUST NOT 发请求 */
  readonly validation: ComputedRef<ReceiverValidation>
  /** 写单个字段(同时回写本地留存) */
  readonly setReceiver: (field: ReceiverFieldKey, value: string) => void
  /** 提交被拦下时调用:开始展示逐项错误(之后随输入实时更新) */
  readonly showErrors: () => void
  /** 重新从本地留存装载(页面 onLoad / 重新进入时调用);无留存则空表单 */
  readonly reload: () => void
}

/**
 * 收货信息表单 composable:三项取值 + 校验 + 本地留存的最小状态机。
 * 页面只做三件事:`reload()` 装载、`setReceiver` 接录入组件事件、
 * 提交前 `showErrors()` + 读 `validation.valid`。
 */
export const useReceiverForm = (storage?: ReceiverStorage): ReceiverFormController => {
  const resolveStorage = (): ReceiverStorage => storage ?? createUniReceiverStorage()

  const draft = ref<ReceiverFormValue>(loadStoredReceiver(resolveStorage()))
  const showingErrors = ref(false)

  const validation = computed<ReceiverValidation>(() => validateReceiver(draft.value))
  const errors = computed<ReceiverFormErrors>(() =>
    showingErrors.value ? validation.value.errors : EMPTY_RECEIVER_ERRORS,
  )
  const model = computed<ReceiverFormView>(() => ({
    // 展示用原样输入(不在每次敲键时 trim,避免把刚输入的空格吃掉);提交用 validation.value
    receiverName: draft.value.receiverName,
    receiverPhone: draft.value.receiverPhone,
    receiverAddress: draft.value.receiverAddress,
    errors: errors.value,
    valid: validation.value.valid,
  }))

  const setReceiver = (field: ReceiverFieldKey, value: string): void => {
    draft.value = { ...draft.value, [field]: value }
    // 本地留存只用于下次进入预填(边界见文件头),写入失败不影响本页流程
    saveStoredReceiver(draft.value, resolveStorage())
  }

  const showErrors = (): void => {
    showingErrors.value = true
  }

  const reload = (): void => {
    draft.value = loadStoredReceiver(resolveStorage())
    showingErrors.value = false
  }

  return { model, validation, setReceiver, showErrors, reload }
}
