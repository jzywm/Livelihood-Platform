/**
 * 资金审计展示口径用例(任务 2.1 / 2.2 的字面口径)。
 *
 * 覆盖父 agent 裁决 1 的两条约束:
 * - 只映射契约枚举值(键集合恰为 PENDING / RECONCILED / DIFF);
 * - 未登记值降级为「显示原值」且不抛错(列表列是纯文本列,故未知值以中性文本呈现),
 *   空值走仓库统一占位符。
 */
import { describe, expect, it } from 'vitest'
import { TEXT_PLACEHOLDER } from '@minsheng/ui'
import {
  RECONCILE_STATUS_FILTER_ALL,
  RECONCILE_STATUS_FILTER_OPTIONS,
  RECONCILE_STATUS_LABEL,
  isFundsReconcileStatus,
  reconcileStatusLabel,
} from './display'

describe('对账状态文案映射(契约枚举 → 中文)', () => {
  it('只登记契约枚举的三个值,不额外发明状态', () => {
    expect(Object.keys(RECONCILE_STATUS_LABEL).sort()).toEqual(['DIFF', 'PENDING', 'RECONCILED'])
  })

  it('契约内值转中文', () => {
    expect(reconcileStatusLabel('PENDING')).toBe('待对账')
    expect(reconcileStatusLabel('RECONCILED')).toBe('已对账')
    expect(reconcileStatusLabel('DIFF')).toBe('不一致')
  })

  it('未登记值降级为原值且不抛错;空值渲染统一占位符', () => {
    expect(() => reconcileStatusLabel('UNKNOWN_STATUS')).not.toThrow()
    expect(reconcileStatusLabel('UNKNOWN_STATUS')).toBe('UNKNOWN_STATUS')
    expect(reconcileStatusLabel(undefined)).toBe(TEXT_PLACEHOLDER)
    expect(reconcileStatusLabel('')).toBe(TEXT_PLACEHOLDER)
    expect(reconcileStatusLabel(null)).toBe(TEXT_PLACEHOLDER)
  })
})

describe('对账状态筛选选项', () => {
  it('首项为「全部」(空串表示不传参),其余与契约枚举一一对应', () => {
    expect(RECONCILE_STATUS_FILTER_ALL).toBe('')
    expect(RECONCILE_STATUS_FILTER_OPTIONS.map((option) => option.value)).toEqual([
      RECONCILE_STATUS_FILTER_ALL,
      'PENDING',
      'RECONCILED',
      'DIFF',
    ])
    expect(RECONCILE_STATUS_FILTER_OPTIONS.map((option) => option.label)).toEqual([
      '全部',
      '待对账',
      '已对账',
      '不一致',
    ])
  })

  it('收窄只认三个契约枚举值', () => {
    expect(isFundsReconcileStatus('PENDING')).toBe(true)
    expect(isFundsReconcileStatus('RECONCILED')).toBe(true)
    expect(isFundsReconcileStatus('DIFF')).toBe(true)
    expect(isFundsReconcileStatus('UNKNOWN')).toBe(false)
    expect(isFundsReconcileStatus('')).toBe(false)
  })
})