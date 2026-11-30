/**
 * P-11 秒杀会场的 query 归一(任务 3.1;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 路由 query 名以 `src/router/routes.ts` 为准:P-11 只有 `actId` 一个参数
 * (`apps/miniprogram/docs/02-页面接口映射.md:137`),键名即契约路径参数名
 * (`GET /prod/seckill/activities/{actId}`),页面不二次改名、不自造参数。
 *
 * `actId` 缺省不是错误:会场允许只带活动列表进入,由 `use-seckill.ts` 选中第一场活动。
 * 非法值(空串 / 纯空白 / 非字符串数字以外的类型)一律按「未提供」处理,不抛错、不白屏。
 */

import type { RawQuery } from '../../router'

/** 会场页的归一化 query */
export interface SeckillQuery {
  /** 选中的秒杀活动编号;缺省 null 表示由页面自己选第一场 */
  readonly actId: string | null
}

/** 读一个非空字符串参数;空白串与其它类型视为未提供(与 `router/query.ts` 同一口径) */
const readText = (raw: RawQuery, key: string): string | null => {
  const value = raw[key]
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

/** P-11 raw query → 归一化 query */
export const parseSeckillQuery = (raw: RawQuery = {}): SeckillQuery => ({
  actId: readText(raw, 'actId'),
})

/**
 * 路径参数编码:`actId` 是契约路径段,编码后再拼 URL,避免特殊字符把路径打断成两段
 * (与 P-10 的 `encodeItemId` 同一做法)。
 */
export const encodeActId = (actId: string): string => encodeURIComponent(actId)
