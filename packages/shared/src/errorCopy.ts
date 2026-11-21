/**
 * 业务码 → 用户可执行动作的唯一映射(openspec/changes/add-frontend-utils tasks 2.4、design.md D11)。
 *
 * 口径:
 * - 覆盖 `status.ts` 的 27 个 `ErrorCode`(含 0),由 `Record<ErrorCode, ErrorCopy>` 保证
 *   编译期不漏项——新增码值不补文案即 typecheck 失败;
 * - 页面与四态容器只消费本表,不得自写第二份文案(apps/docs/03 §4 明确「禁止前端自造状态词」);
 * - 3008(幂等键冲突)按 spec「不得按失败处理」给出「处理中」+ 查看记录动作,
 *   **不得出现「重试」**,否则诱导用户立刻重下第二笔(design.md D5);
 * - 未登记码退化为兜底文案并保留链路标识,不得被静默吞掉(spec「未登记业务码走兜底」);
 * - 本模块是纯函数表,不改 `ApiErrorKind`(D11 的边界:kind 由传输层变更持有)。
 */
import type { ErrorCode } from './status'

/** 文案语气:与四态容器/徽章的语义档位对齐(success|info|warning|error|neutral) */
export type ErrorTone = 'success' | 'info' | 'warning' | 'error' | 'neutral'

/** 一条业务码文案:标题、可执行动作、语气,可选链路标识补充说明 */
export interface ErrorCopy {
  readonly title: string
  readonly action: string
  readonly tone: ErrorTone
  /** 链路标识等补充信息;仅在调用方给出 traceId 或走兜底时出现 */
  readonly detail?: string
}

/**
 * 逐码文案表。动作列写「用户下一步能做什么」,不写「请联系管理员」这类无落点的话。
 * 3008 的动作固定为查看记录:结果未知时前端 MUST NOT 引导重试(design.md D5)。
 */
export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  // 0 · 成功
  0: { title: '操作成功', action: '查看处理结果', tone: 'success' },

  // 1xxx · 入参类:用户可自行补齐或修正
  1001: { title: '请求缺少必要参数', action: '补齐必填信息后重新提交', tone: 'warning' },
  1002: { title: '参数格式不正确', action: '按页面提示修正格式后重新提交', tone: 'warning' },
  1003: { title: '参数取值不在允许范围', action: '重新选择有效选项后提交', tone: 'warning' },

  // 2xxx · 鉴权与限流
  2001: { title: '登录已过期', action: '重新登录后继续', tone: 'warning' },
  2002: { title: '无权限访问', action: '切换为有权限的账号，或申请开通该权限', tone: 'error' },
  2003: { title: '需要完成二次验证', action: '完成二次身份验证（MFA）后继续', tone: 'warning' },
  2004: { title: '操作过于频繁', action: '等待限流窗口结束后再试', tone: 'warning' },

  // 3xxx · 业务状态类:多数能给出下一步入口
  3001: { title: '尚未完成实名', action: '前往实名认证并提交审核', tone: 'warning' },
  3002: { title: '实名信息不匹配', action: '核对姓名与证件号后重新提交', tone: 'error' },
  3003: { title: '证照核验未通过', action: '重新拍摄并上传清晰证照', tone: 'error' },
  3004: { title: '信用分不足', action: '查看信用分明细，改善后再次申请', tone: 'warning' },
  3005: { title: '商户尚未入驻', action: '前往提交商户入驻申请', tone: 'warning' },
  3006: { title: '内容不存在或已删除', action: '返回列表刷新后重新选择', tone: 'neutral' },
  3007: { title: '当前状态不允许该操作', action: '刷新页面，按当前状态可执行的操作继续', tone: 'warning' },
  3008: { title: '处理中', action: '查看记录，确认该笔是否已完成', tone: 'info' },
  3009: { title: '资金对账不一致', action: '查看对账明细并联系财务核对', tone: 'error' },
  3010: { title: '涉及未成年人，操作已拦截', action: '停止该操作，先完成年龄与监护核实', tone: 'error' },
  3011: { title: '内容不符合规范', action: '按规范修改内容后重新提交', tone: 'error' },

  // 4xxx · 外部通道失败:可重试或换通道
  4001: { title: '实名认证通道失败', action: '稍后重新发起认证，或改用其他认证方式', tone: 'error' },
  4002: { title: '支付通道失败', action: '稍后重试，请勿重复支付', tone: 'error' },
  4003: { title: '智能服务暂时不可用', action: '稍后重试，或转人工工单处理', tone: 'error' },
  4004: { title: '短信通道失败', action: '稍后重新获取验证码', tone: 'error' },

  // 5xxx · 服务端故障:重试与客服兜底
  5000: { title: '服务内部错误', action: '稍后重试，若持续失败请携带链路标识联系客服', tone: 'error' },
  5001: { title: '数据服务异常', action: '稍后重试，若持续失败请联系客服', tone: 'error' },
  5002: { title: '依赖服务响应超时', action: '稍后重试，或查看服务状态公告', tone: 'error' },
  5003: { title: '网关暂不可用', action: '稍后重试，或查看运维公告', tone: 'error' },
}

/** 兜底标题前缀:保留原始码值,便于排障时一眼定位(不得被静默吞掉) */
const FALLBACK_TITLE_PREFIX = '未知错误'

/**
 * 构造兜底文案:标题带原始码值,动作告知如何提供链路标识,detail 保留可复制标识。
 * `traceId` 缺失时也给出说明,避免页面呈现空白(spec 未登记码场景)。
 */
const fallbackCopy = (code: number, traceId?: string): ErrorCopy => {
  const detail =
    traceId === undefined || traceId.trim() === ''
      ? '未返回链路标识，请重试并记录发生时间'
      : `链路标识：${traceId.trim()}`
  return {
    title: `${FALLBACK_TITLE_PREFIX}（业务码 ${code}）`,
    action: '复制链路标识后联系客服核对',
    tone: 'error',
    detail,
  }
}

/**
 * 业务码查表:返回标题/动作/语气;未登记码返回含链路标识的兜底,绝不抛错、绝不返回 undefined。
 * 给出 traceId 时以 `detail` 携带,便于用户复制给客服(已登记码同样适用)。
 */
export function describeCode(code: number, traceId?: string): ErrorCopy {
  // 用 hasOwnProperty 排除 'constructor'/'toString' 等原型链键被误判为已登记
  const known = Object.prototype.hasOwnProperty.call(ERROR_COPY, code)
  if (!known) return fallbackCopy(code, traceId)

  const entry = ERROR_COPY[code as ErrorCode]
  if (traceId === undefined || traceId.trim() === '') return entry
  return { ...entry, detail: `链路标识：${traceId.trim()}` }
}
