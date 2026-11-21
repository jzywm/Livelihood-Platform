/**
 * 埋点属性清洗 —— 纯函数层(openspec/changes/add-frontend-utils tasks 2.6、design.md D13 邻近口径)。
 *
 * 依据 apps/docs/06 §8「上报日志不携带密码/令牌/身份证号/手机号明文」与 spec
 * 「埋点属性 MUST 在出口前清洗」:
 * - 键名命中敏感词(令牌/密码/密钥/证件号/手机号/银行卡/账号)直接剔除,宁可少上报也不泄露;
 * - 值形如手机号(11 位 `1[3-9]…`)或 18 位身份证号(含末位 X)的字符串同样剔除,
 *   防止敏感值挂在 `contact`/`remark` 这类中性键名下漏网;
 * - **不改变 `trackEvent` 的既有行为**(utils.ts 保持原样):需要清洗的调用方用
 *   `createSanitizingSink` 包一层出口,或在上报前显式调用 `sanitizeTrackProps`;
 * - 只做剔除,不做「脱敏后上报」:埋点不需要知道被脱敏的部分。
 */
import type { TrackProps, TrackSink } from './utils'

/**
 * 敏感键名模式:覆盖契约与文档点名的 token|password|secret|idNo|mobile|phone|bank|accountNo|cardNo,
 * 并兼容下划线/连字符写法(`id_no`、`account-no`、`mobile_phone`)。
 */
export const SENSITIVE_KEY_PATTERN =
  /(token|password|passwd|secret|id[_-]?no|mobile|phone|bank|account[_-]?no|card[_-]?no)/i

/** 11 位境内手机号 */
const MOBILE_VALUE_PATTERN = /^1[3-9]\d{9}$/

/** 18 位身份证号(末位可为 X) */
const ID_CARD_VALUE_PATTERN = /^\d{17}[\dXx]$/

/** 值本身是否是明文敏感标识(只判断整个值,避免把普通备注误判成敏感) */
const isSensitiveValue = (value: string | number | boolean): boolean => {
  if (typeof value === 'boolean') return false
  const text = String(value).trim()
  return MOBILE_VALUE_PATTERN.test(text) || ID_CARD_VALUE_PATTERN.test(text)
}

/**
 * 清洗埋点属性:返回新对象,不修改入参;`undefined` 视为空属性返回 `{}`。
 * 键名命中 `SENSITIVE_KEY_PATTERN` 或值命中手机号/身份证形态的属性会被剔除。
 */
export function sanitizeTrackProps(props: TrackProps | undefined): TrackProps {
  if (props === undefined) return {}

  const clean: TrackProps = {}
  for (const [key, value] of Object.entries(props)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue
    if (isSensitiveValue(value)) continue
    clean[key] = value
  }
  return clean
}

/**
 * 给已有出口套一层清洗:返回的 sink 会先清洗再转交。
 * 保持 `trackEvent(event)`(无属性)时仍以 `undefined` 透传,不改变既有调用语义。
 */
export function createSanitizingSink(sink: TrackSink): TrackSink {
  return (event: string, props?: TrackProps): void => {
    sink(event, props === undefined ? undefined : sanitizeTrackProps(props))
  }
}
