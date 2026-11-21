/**
 * 通用纯函数 —— packages/shared 的统一入口。
 * 脱敏口径必须集中在此(apps/docs/06 §2:「脱敏逻辑集中在 packages/shared 统一函数,
 * 禁止页面各写一套」),页面不得自写脱敏。
 */

/** 埋点上报属性:只允许标量,避免把整个对象塞进上报内容 */
export type TrackProps = Record<string, string | number | boolean>

/**
 * 埋点上报出口。本变更只预留调用位,上报 SDK 与端点待技术方案细化
 * (openspec design.md Open Question 3)。
 */
export type TrackSink = (event: string, props?: TrackProps) => void

let trackSink: TrackSink | null = null

/** 注册埋点出口;传 null 撤销(后续接入 SDK 时由应用根注入) */
export function setTrackSink(sink: TrackSink | null): void {
  trackSink = sink
}

/**
 * 上报一个埋点事件:未注册出口时为空实现,绝不抛错打断页面流程。
 * apps/docs/06 §8:上报内容不得携带密码、令牌、身份证号、手机号明文。
 */
export function trackEvent(event: string, props?: TrackProps): void {
  if (!trackSink) return
  trackSink(event, props)
}

/**
 * 手机号脱敏:保留前 3 位与后 4 位(对齐 apps/docs/06 §2 的示例口径 138****0000)。
 * 空值返回空串;不足 7 位无法保留前后段,统一返回 ****;星号数量随长度变化,不放大原文。
 */
export function maskPhone(value: string | null | undefined): string {
  const raw = value?.trim() ?? ''
  if (raw.length === 0) return ''
  if (raw.length < 7) return '****'
  const hidden = Math.max(2, raw.length - 7)
  return raw.slice(0, 3) + '*'.repeat(hidden) + raw.slice(-4)
}

/**
 * 身份证号脱敏:保留前 6 位与后 4 位(18 位证件号输出 18 位等长串)。
 * 空值返回空串;≤4 位返回 ****;5-10 位保留前 2 位与后 2 位。
 * 后两条口径 apps/docs/06 未逐项规定,待与后端脱敏函数对齐。
 */
export function maskIdCard(value: string | null | undefined): string {
  const raw = value?.trim() ?? ''
  if (raw.length === 0) return ''
  if (raw.length <= 4) return '****'
  if (raw.length <= 10) return raw.slice(0, 2) + '*'.repeat(raw.length - 4) + raw.slice(-2)
  return raw.slice(0, 6) + '*'.repeat(raw.length - 10) + raw.slice(-4)
}
