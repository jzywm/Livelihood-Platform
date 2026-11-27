/**
 * 状态词字典单测:锁死三件事——(1) 逐域「字典枚举集合 == 契约枚举集合」;(2) 每条 label 是契约中文文案;
 * (3) 每条 tone 落在五档之内且与 design.md D4 表一致。另覆盖 getStatusEntry 的已登记/未登记/域不存在三种输入。
 * 期望值一律硬编码:若从 STATUS_DICTIONARY 自身推导,漏写一个枚举就测不出来了。
 */
import { describe, expect, it } from 'vitest'
import { ROLE_HOME_ROUTE, ROLE_VALUES, Role, STATUS_DICTIONARY, getStatusEntry } from './status'
import type { StatusDomain, StatusEntry, StatusTone } from './status'
import * as statusModule from './status'

/** 五档语义取值之和(design.md D2;对应 apps/docs/03-组件与交互规范.md:42-49 的六档) */
const TONES: readonly StatusTone[] = ['success', 'primary', 'warning', 'error', 'neutral']

/** 契约枚举值集合,逐域硬编码(每域注释给出行号出处,不得从字典推导) */
const CONTRACT_ENUMS: Record<StatusDomain, readonly string[]> = {
  /** services/ticket/docs/openapi.yaml:586 enum */
  ticket: ['SUBMITTED', 'PROCESSING', 'RESOLVED', 'ESCALATED', 'CLOSED'],
  /** services/delivery/docs/openapi.yaml:1288 enum */
  delivery: [
    'PENDING_PAYMENT',
    'PENDING_ACCEPT',
    'PREPARING',
    'READY',
    'DELIVERING',
    'DELIVERED',
    'COMPLETED',
    'CANCELLED',
    'ABNORMAL',
  ],
  /** services/settle/docs/openapi.yaml:666 enum */
  settle: [
    'PENDING_VALIDATION',
    'DISBURSING',
    'PAID',
    'CONFIRMED',
    'FAILED',
    'OVERDUE',
    'URGED',
    'RESOLVED',
  ],
  /** services/prod/docs/openapi.yaml:522 enum(ItemStatus) */
  prod: ['DRAFT', 'REVIEWING', 'LISTED', 'DELISTED', 'FORCE_DELISTED'],
  /** services/trace/docs/openapi.yaml:737 enum(ChainNode.status) */
  trace: ['REGISTERED', 'MISSING'],
  /** services/cred/docs/openapi.yaml:573 enum(红榜/黑榜;同源 services/prod/docs/openapi.yaml:699 的 RED/BLACK) */
  cred: ['RED', 'BLACK'],
  /** services/aicore/docs/openapi.yaml:1090 enum(VisionReviewStatus) */
  aicore: ['AI_PROCESSING', 'PENDING', 'CONFIRMED', 'REFERRED', 'REJECTED', 'ARCHIVED'],
}

/** 字典的按域视图:让 Object.keys/Object.values 拿到确定类型,避免 any 逃逸 */
const DICTIONARY: Record<StatusDomain, Record<string, StatusEntry>> = STATUS_DICTIONARY

const DOMAINS = Object.keys(CONTRACT_ENUMS) as readonly StatusDomain[]

/** 把域/枚举值拼成断言信息里可读的键 */
const key = (domain: StatusDomain, status: string): string => `${domain}/${status}`

describe('状态词字典 · 与契约一致', () => {
  it('域集合恰为七个契约域', () => {
    expect(Object.keys(STATUS_DICTIONARY).sort()).toEqual([
      'aicore',
      'cred',
      'delivery',
      'prod',
      'settle',
      'ticket',
      'trace',
    ])
  })

  it('逐域:字典枚举值集合等于契约枚举值集合', () => {
    for (const domain of DOMAINS) {
      expect(Object.keys(DICTIONARY[domain]).sort(), `${domain} 域枚举集合应等于契约 enum`).toEqual(
        [...CONTRACT_ENUMS[domain]].sort(),
      )
    }
  })

  it('逐域:label 非空、为中文文案、不等于枚举原值', () => {
    for (const domain of DOMAINS) {
      for (const status of CONTRACT_ENUMS[domain]) {
        const entry = getStatusEntry(domain, status)
        expect(entry, `${key(domain, status)} 应已登记`).toBeDefined()
        const label = entry?.label ?? ''
        expect(label.trim().length, `${key(domain, status)} 的 label 不得为空`).toBeGreaterThan(0)
        expect(label, `${key(domain, status)} 的 label 不得等于枚举原值`).not.toBe(status)
        expect(/[^\x20-\x7e]/.test(label), `${key(domain, status)} 的 label 应为中文文案`).toBe(true)
      }
    }
  })

  it('逐域:每个 tone 落在五档取值之和内', () => {
    for (const domain of DOMAINS) {
      for (const status of CONTRACT_ENUMS[domain]) {
        expect(TONES, `${key(domain, status)} 的 tone 越界`).toContain(
          getStatusEntry(domain, status)?.tone,
        )
      }
    }
  })
})

describe('语义档位 · design.md D4 表逐行', () => {
  /** D4:104-127 逐行展开,行号标注在每条之后 */
  const D4: readonly (readonly [StatusDomain, string, StatusTone])[] = [
    ['ticket', 'SUBMITTED', 'primary'], // D4:104
    ['ticket', 'PROCESSING', 'primary'], // D4:105
    ['ticket', 'RESOLVED', 'success'], // D4:106
    ['ticket', 'CLOSED', 'success'], // D4:107
    ['ticket', 'ESCALATED', 'warning'], // D4:108
    ['delivery', 'PENDING_PAYMENT', 'primary'], // D4:109
    ['delivery', 'PENDING_ACCEPT', 'primary'], // D4:109
    ['delivery', 'PREPARING', 'primary'], // D4:109
    ['delivery', 'READY', 'primary'], // D4:109
    ['delivery', 'DELIVERING', 'primary'], // D4:109
    ['delivery', 'DELIVERED', 'success'], // D4:110
    ['delivery', 'COMPLETED', 'success'], // D4:110
    ['delivery', 'CANCELLED', 'neutral'], // D4:111
    ['delivery', 'ABNORMAL', 'error'], // D4:112
    ['settle', 'PENDING_VALIDATION', 'primary'], // D4:113
    ['settle', 'DISBURSING', 'primary'], // D4:113
    ['settle', 'PAID', 'success'], // D4:114
    ['settle', 'CONFIRMED', 'success'], // D4:114
    ['settle', 'RESOLVED', 'success'], // D4:114
    ['settle', 'FAILED', 'error'], // D4:115
    ['settle', 'OVERDUE', 'warning'], // D4:116
    ['settle', 'URGED', 'warning'], // D4:116
    ['prod', 'DRAFT', 'neutral'], // D4:117
    ['prod', 'REVIEWING', 'warning'], // D4:118
    ['prod', 'LISTED', 'success'], // D4:119
    ['prod', 'DELISTED', 'neutral'], // D4:120
    ['prod', 'FORCE_DELISTED', 'error'], // D4:120
    ['trace', 'REGISTERED', 'success'], // D4:121
    ['trace', 'MISSING', 'error'], // D4:122
    ['cred', 'RED', 'success'], // D4:123
    ['cred', 'BLACK', 'error'], // D4:123
    ['aicore', 'AI_PROCESSING', 'warning'], // D4:124
    ['aicore', 'PENDING', 'warning'], // D4:124
    ['aicore', 'CONFIRMED', 'success'], // D4:125
    ['aicore', 'REFERRED', 'warning'], // D4:126
    ['aicore', 'REJECTED', 'error'], // D4:127
  ]

  it('D4 表逐行:字典档位与 D4 规定一致', () => {
    for (const [domain, status, tone] of D4) {
      expect(getStatusEntry(domain, status)?.tone, `${key(domain, status)} 档位应等于 design.md D4 表`).toBe(
        tone,
      )
    }
  })

  it('D4 表覆盖全部词表条目,仅 aicore/ARCHIVED 未覆盖', () => {
    const covered = new Set(D4.map(([domain, status]) => key(domain, status)))
    const all = DOMAINS.flatMap((domain) => CONTRACT_ENUMS[domain].map((status) => key(domain, status)))
    expect(all.filter((item) => !covered.has(item))).toEqual(['aicore/ARCHIVED'])
  })

  it('D4 未覆盖的 aicore/ARCHIVED 按六档语义取 neutral', () => {
    // 依据 services/aicore/docs/openapi.yaml:510「ARCHIVE 归档(低置信忽略)」+ 03-组件与交互规范.md:48
    expect(getStatusEntry('aicore', 'ARCHIVED')?.tone).toBe('neutral')
  })
})

describe('getStatusEntry 查询入口', () => {
  it('已登记:返回契约文案与档位', () => {
    expect(getStatusEntry('ticket', 'PROCESSING')).toEqual({ label: '处理中', tone: 'primary' })
  })

  it('未登记枚举:返回 undefined 且不抛错', () => {
    expect(getStatusEntry('ticket', 'NOT_A_REAL_STATUS')).toBeUndefined()
  })

  it('域不存在:返回 undefined 且不抛错', () => {
    expect(getStatusEntry('unknown-domain', 'PROCESSING')).toBeUndefined()
  })

  it('原型链上的键不误判为已登记', () => {
    expect(getStatusEntry('ticket', 'constructor')).toBeUndefined()
    expect(getStatusEntry('constructor', 'PROCESSING')).toBeUndefined()
    expect(getStatusEntry('ticket', 'toString')).toBeUndefined()
  })
})

/**
 * 登录落地路由(refactor-multi-end-routing 任务 1.2 / design.md D5;运营与骑手改指 `/` 见
 * trim-pc-to-delivered-scope design.md D8):
 * 期望值硬编码自 apps/docs/页面清单与信息架构.md:78,不从 ROLE_HOME_ROUTE 自身推导,
 * 否则改错一条映射也测不出来。
 */
describe('ROLE_HOME_ROUTE:角色 → 登录落地路由', () => {
  it('六个角色落地逐条命中(六方角色全覆盖)', () => {
    expect(ROLE_HOME_ROUTE[Role.CONSUMER]).toBe('/')
    expect(ROLE_HOME_ROUTE[Role.MERCHANT]).toBe('/workspace')
    expect(ROLE_HOME_ROUTE[Role.SUPPLIER]).toBe('/workspace')
    expect(ROLE_HOME_ROUTE[Role.REGULATOR]).toBe('/supervise')
    // 运营端与骑手端本期 PC 零页面,落消费端首页(design.md D8)
    expect(ROLE_HOME_ROUTE[Role.OPERATOR]).toBe('/')
    expect(ROLE_HOME_ROUTE[Role.WORKER]).toBe('/')
  })

  /**
   * spec platform-frontend-routing MODIFIED「登录按主角色落地…」的
   * Scenario「运营与骑手角色落在消费端首页」:两条端本期 PC 零页面,原落地路由会直接落 404。
   */
  it('运营与骑手角色落在消费端首页,不再落 /ops 或 /rider', () => {
    expect(ROLE_HOME_ROUTE[Role.OPERATOR]).toBe('/')
    expect(ROLE_HOME_ROUTE[Role.WORKER]).toBe('/')
    // 零页面的两条端前缀不得再作为任何角色的落地页
    expect(Object.values(ROLE_HOME_ROUTE)).not.toContain('/ops')
    expect(Object.values(ROLE_HOME_ROUTE)).not.toContain('/rider')
  })

  it('角色取值集合与 ROLE_VALUES 一致,无遗漏无多余', () => {
    expect(Object.keys(ROLE_HOME_ROUTE).sort()).toEqual([...ROLE_VALUES].sort())
  })

  it('消费端落地是根命名空间,不再存在指向 /manage 的消费端落地', () => {
    expect(ROLE_HOME_ROUTE[Role.CONSUMER]).toBe('/')
    // /manage 是经营能力域前缀,不是任何角色的落地页(入口页为 /workspace)
    expect(Object.values(ROLE_HOME_ROUTE)).not.toContain('/manage')
  })

  it('ROLE_HOME_SCOPE 已删除:模块不再导出该常量', () => {
    expect(Object.prototype.hasOwnProperty.call(statusModule, 'ROLE_HOME_SCOPE')).toBe(false)
    expect(Object.keys(statusModule)).not.toContain('ROLE_HOME_SCOPE')
  })
})
