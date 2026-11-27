/**
 * 资金流水审计 CSV 导出用例(任务 2.2;design.md D5)。
 *
 * 覆盖 spec Scenario「导出带范围」:
 * - 文件头**标注生成时间与筛选条件**(另加「全部命中」的数据范围行),不写「第 N 页」;
 * - 导出内容经过**统一脱敏**:关联商户 / 付款方账户 / 收款方账户的原值不出现在文件里,
 *   脱敏值出现在文件里(给出前后对照)。
 * 另断言:未筛选时文件头如实写「不限 / 全部」、金额导出契约原值、RFC 4180 转义、文件名带生成时间。
 *
 * 生成时间注入固定时刻(UTC 2026-11-23T13:00:00Z),因此表头与文件名可精确断言;
 * 本用例不调用落盘函数,不真的下载。「全量命中」的翻页取数由 `data.test.tsx` 覆盖。
 */
import { describe, expect, it } from 'vitest'
import type { FundsAuditFlow } from './data'
import { buildFundsAuditCsv, FUNDS_EXPORT_HEADERS, fundsAuditExportFileName } from './export'

/** 生成时间:UTC 13:00 = 东八区 21:00 */
const GENERATED_AT = new Date('2026-11-23T13:00:00Z')

/** 契约同形流水:商户与账户给明文,便于做「脱敏前 → 脱敏后」对照 */
function makeFlow(overrides: Partial<FundsAuditFlow> = {}): FundsAuditFlow {
  return {
    flowId: 'flw_a1b2c3d4e5f6',
    type: 'SPLIT',
    direction: 'IN',
    amount: '3200.00',
    status: 'SUCCEEDED',
    occurredAt: '2026-11-15T02:30:00Z',
    merchantName: '杭州鲜丰蔬果有限公司',
    payerId: 'acc_payer_0001',
    payeeId: 'acc_payee_0002',
    bizType: '分账',
    reconcileStatus: 'RECONCILED',
    ...overrides,
  }
}

const FLOW = makeFlow()

/** 生成 CSV:默认按「时间区间 + 对账状态」筛选 */
function buildCsv(
  flows: readonly FundsAuditFlow[] = [FLOW],
  overrides: Partial<Parameters<typeof buildFundsAuditCsv>[1]> = {},
): string {
  return buildFundsAuditCsv(flows, {
    filters: { from: '2026-11-01', to: '2026-11-20', reconcileStatus: 'PENDING' },
    generatedAt: GENERATED_AT,
    ...overrides,
  })
}

/** CSV 的数据行(去掉 BOM、4 行注释头与 1 行表头) */
function dataLines(csv: string): string[] {
  return csv
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
}

describe('CSV 文件头:生成时间 / 筛选条件 / 数据范围(spec Scenario「导出带范围」)', () => {
  it('标注生成时间(东八区)、筛选条件与「全部命中」的数据范围', () => {
    const csv = buildCsv()

    // UTF-8 BOM:Excel 打开中文列名不乱码
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('# 生成时间：2026-11-23 21:00:00')
    expect(csv).toContain('# 筛选条件：时间范围 2026-11-01 至 2026-11-20；对账状态 待对账')
    expect(csv).toContain('# 数据范围：按当前筛选条件导出的全部命中，共 1 条')
    // 导出范围是「全部命中」,不出现分页口径
    expect(csv).not.toContain('第 1 页')
  })

  it('未筛选时如实写「不限」与「全部」,不留空', () => {
    const csv = buildCsv([FLOW], { filters: {} })

    expect(csv).toContain('# 筛选条件：时间范围 不限 至 不限；对账状态 全部')
  })

  it('对账状态文案取统一映射:DIFF 导出为「不一致」', () => {
    const csv = buildCsv([makeFlow({ reconcileStatus: 'DIFF' })], {
      filters: { from: '2026-11-01', to: '2026-11-20', reconcileStatus: 'DIFF' },
    })

    expect(csv).toContain('# 筛选条件：时间范围 2026-11-01 至 2026-11-20；对账状态 不一致')
  })

  it('数据行数 = 传入的命中条数,表头与列定义一一对应', () => {
    const flows = [makeFlow({ flowId: 'flw_1' }), makeFlow({ flowId: 'flw_2' }), makeFlow({ flowId: 'flw_3' })]
    const csv = buildCsv(flows)

    expect(csv).toContain('# 数据范围：按当前筛选条件导出的全部命中，共 3 条')
    // 第一行是表头,其余为数据行
    expect(dataLines(csv)).toHaveLength(4)
    expect(dataLines(csv)[0]).toBe(FUNDS_EXPORT_HEADERS.join(','))
  })
})

describe('导出前统一脱敏(任务 2.2 的「字段已脱敏」)', () => {
  it('关联商户与收付款账户:原值不出现,脱敏值出现', () => {
    const csv = buildCsv()

    // 脱敏前(契约原值)
    expect(csv).not.toContain('杭州鲜丰蔬果有限公司')
    expect(csv).not.toContain('acc_payer_0001')
    expect(csv).not.toContain('acc_payee_0002')
    // 脱敏后(maskName:首尾保留、中段打码;maskAccountNo:前 3 后 4)
    expect(csv).toContain('杭********司')
    expect(csv).toContain('acc*******0001')
    expect(csv).toContain('acc*******0002')
  })

  it('已脱敏值再次导出保持原样(脱敏入口幂等,不吞掉可见位)', () => {
    const csv = buildCsv([
      makeFlow({ merchantName: '张*农资', payerId: '6222********890', payeeId: '622***1234' }),
    ])

    expect(csv).toContain('张*农资')
    expect(csv).toContain('6222********890')
    expect(csv).toContain('622***1234')
  })

  it('空值列在 CSV 里留空(界面才用占位符,文件里不留「—」当数据)', () => {
    const csv = buildCsv([
      makeFlow({
        merchantName: undefined,
        payerId: undefined,
        payeeId: undefined,
        bizType: undefined,
        amount: undefined,
        reconcileStatus: undefined,
      }),
    ])
    const dataLine = csv.split('\r\n').find((line) => line.startsWith('2026-11-15 10:30:00'))

    expect(dataLine).toBeDefined()
    expect(dataLine?.endsWith(',')).toBe(true)
    expect(dataLine).not.toContain('—')
  })

  it('不含脱敏函数覆盖不到的字段:channelOrderNo / hash 不导出', () => {
    const csv = buildCsv([
      makeFlow({ channelOrderNo: 'wx202601151030001234', hash: 'a3f2b1c9d8e7f6a5' }),
    ])

    expect(csv).not.toContain('wx202601151030001234')
    expect(csv).not.toContain('a3f2b1c9d8e7f6a5')
  })
})

describe('CSV 内容口径', () => {
  it('金额导出契约原值(不带千分位),时间按东八区展示', () => {
    const csv = buildCsv([makeFlow({ amount: '1234567.80' })])

    expect(csv).toContain('2026-11-15 10:30:00')
    expect(csv).toContain('1234567.80')
    expect(csv).not.toContain('1,234,567.80')
  })

  it('含逗号 / 双引号的字段按 RFC 4180 转义', () => {
    const csv = buildCsv([makeFlow({ bizType: '服务费,含税' })])

    expect(csv).toContain('"服务费,含税"')
  })
})

describe('导出文件名', () => {
  it('带生成时间(东八区 YYYYMMDD-HHmmss)', () => {
    expect(fundsAuditExportFileName(GENERATED_AT)).toBe('funds-audit-20261123-210000.csv')
  })
})