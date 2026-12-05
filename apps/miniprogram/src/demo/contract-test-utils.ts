/**
 * 演示数据 ↔ 契约字段的比对工具(只在单测里用;文件名不匹配 vitest 的 `*.spec.ts` 收集规则)。
 *
 * 两个单测文件共用同一套判定,避免各写一份「看起来通过」的断言:
 * - `diffKeys`:缺必填字段 / 契约外字段 / 值为 `undefined` 的字段;
 * - `expectContractShaped`:把差异连同标签一起断言为空。
 */

import { expect } from 'vitest'
import type { ContractShape } from './contract'

/** 一次字段比对的结果:缺必填字段 / 契约外字段 / 值为 undefined 的字段 */
export interface KeyDiff {
  readonly missing: string[]
  readonly extra: string[]
  readonly undefinedKeys: string[]
}

/** 双向比对:演示数据对象的键集与契约字段表逐项对照 */
export const diffKeys = (shape: ContractShape, value: unknown): KeyDiff => {
  if (typeof value !== 'object' || value === null) {
    return { missing: [...shape.required], extra: [], undefinedKeys: [] }
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  return {
    missing: shape.required.filter((key) => !keys.includes(key)),
    extra: keys.filter((key) => !shape.keys.includes(key)),
    undefinedKeys: keys.filter((key) => record[key] === undefined),
  }
}

/** 断言一份演示数据与契约字段表完全对得上(缺字段 / 多字段都点名) */
export const expectContractShaped = (shape: ContractShape, label: string, value: unknown): void => {
  const diff = diffKeys(shape, value)
  expect({ label, ...diff }).toEqual({ label, missing: [], extra: [], undefinedKeys: [] })
}