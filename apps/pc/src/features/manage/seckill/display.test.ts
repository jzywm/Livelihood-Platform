/**
 * 秒杀展示口径用例(openspec 变更 add-manage-backoffice-pages · 任务 6.1)。
 *
 * 覆盖:状态文案(契约三值 + 契约外原样呈现)、库存锁定原因只对进行中 / 已结束给出、
 * 已抢比例的百分比展示与缺字段占位。
 */
import { describe, expect, it } from 'vitest'
import { TEXT_PLACEHOLDER } from '@minsheng/ui'
import {
  SECKILL_STATUS_FILTER_OPTIONS,
  formatSoldRatio,
  isSeckillActivityStatus,
  seckillStatusLabel,
  seckillStockLockReason,
} from './display'

describe('状态文案与筛选选项', () => {
  it('契约三值按 description 展示为预告 / 进行中 / 已结束', () => {
    expect(seckillStatusLabel('UPCOMING')).toBe('预告')
    expect(seckillStatusLabel('ONGOING')).toBe('进行中')
    expect(seckillStatusLabel('ENDED')).toBe('已结束')
  })

  it('契约外状态原样呈现,不吞值(保留可诊断性)', () => {
    expect(seckillStatusLabel('PAUSED')).toBe('PAUSED')
  })

  it('状态收窄只认契约枚举', () => {
    expect(isSeckillActivityStatus('ONGOING')).toBe(true)
    expect(isSeckillActivityStatus('')).toBe(false)
    expect(isSeckillActivityStatus('ongoing')).toBe(false)
  })

  it('筛选选项含「全部」与三个契约状态', () => {
    expect(SECKILL_STATUS_FILTER_OPTIONS.map((option) => option.value)).toEqual([
      '',
      'UPCOMING',
      'ONGOING',
      'ENDED',
    ])
  })
})

describe('库存锁定原因(spec Scenario「进行中活动不可改库存」)', () => {
  it('进行中给出原因', () => {
    expect(seckillStockLockReason('ONGOING')).toContain('进行中')
    expect(seckillStockLockReason('ONGOING')).toContain('库存不可修改')
  })

  it('已结束给出原因', () => {
    expect(seckillStockLockReason('ENDED')).toContain('已结束')
  })

  it('预告不锁定,返回 null', () => {
    expect(seckillStockLockReason('UPCOMING')).toBeNull()
  })
})

describe('已抢比例', () => {
  it('契约 soldRatio(0~1)展示为百分比整数', () => {
    expect(formatSoldRatio(0.63)).toBe('63%')
    expect(formatSoldRatio(0)).toBe('0%')
    expect(formatSoldRatio(1)).toBe('100%')
  })

  it('缺字段 / 非有限数给占位符,不臆造 0%', () => {
    expect(formatSoldRatio(undefined)).toBe(TEXT_PLACEHOLDER)
    expect(formatSoldRatio(null)).toBe(TEXT_PLACEHOLDER)
    expect(formatSoldRatio(Number.NaN)).toBe(TEXT_PLACEHOLDER)
  })
})