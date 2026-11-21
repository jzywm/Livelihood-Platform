/**
 * 助手 J-02 白名单单测（tasks 4.2）。
 *
 * 期望值来源：`apps/docs/页面清单与信息架构.md` §4.5（`:373-374`）点名的六条「白名单可跳」页面，
 * 页面名与建议路由取自同文档 §3 的对应行（`:205` S-02、`:209` S-06、`:249` M-10、`:289` R-05、
 * `:295` R-12、`:310` O-01），所需角色取自各行第 7 列（全员 / 商户 / 监管 / 运营）。
 * 下表是**逐条手抄 IA 原文**得到的期望，不从实现常量反抄——注册表或过滤逻辑改错时本表保持原文口径，
 * 测试即红。
 */
import { describe, expect, it, vi } from 'vitest'
import { Role } from '@minsheng/shared'
import {
  assistantTargetPaths,
  assistantTargets,
  confirmAssistantJump,
  isAssistantTarget,
} from './whitelist'
import { assistantWhitelistFor, ROUTE_REGISTRY } from '../../routes/registry'
import type { RouteEntry } from '../../routes/registry'

/** 一条 IA 点名的白名单页：页面编号、页面名、建议路由、有权进入的角色集合 */
interface IaWhitelistPage {
  readonly pageId: string
  readonly name: string
  readonly path: string
  readonly roles: readonly Role[]
}

/** IA:374 点名的六条「白名单可跳」页（逐字取 IA §3，来源行见文件头） */
const IA_WHITELIST_PAGES: readonly IaWhitelistPage[] = [
  { pageId: 'S-02', name: '一店一档档案公开页', path: '/shops/:id', roles: [Role.CONSUMER] },
  { pageId: 'S-06', name: '扫码验真/溯源结果页', path: '/trace/:code', roles: [Role.CONSUMER] },
  { pageId: 'M-10', name: '工资代付', path: '/manage/payroll', roles: [Role.MERCHANT] },
  { pageId: 'R-05', name: '预警看板', path: '/supervise/alerts', roles: [Role.REGULATOR] },
  { pageId: 'R-12', name: '工单分派/升级', path: '/supervise/tickets', roles: [Role.REGULATOR] },
  { pageId: 'O-01', name: '配送运营工作台', path: '/ops', roles: [Role.OPERATOR] },
]

/** 六方角色全持有：用于证明「白名单不是静态全量」之外的另一端（全量可达） */
const ALL_ROLES: readonly Role[] = [
  Role.CONSUMER,
  Role.MERCHANT,
  Role.SUPPLIER,
  Role.WORKER,
  Role.REGULATOR,
  Role.OPERATOR,
]

const pageIdsOf = (entries: readonly RouteEntry[]): readonly string[] =>
  entries.map((entry) => entry.pageId)

/** 取当前角色集合下某条白名单页；取不到即测试失败并指出编号 */
function targetOf(pageId: string, roles: readonly Role[]): RouteEntry {
  const entry = assistantTargets(roles).find((candidate) => candidate.pageId === pageId)
  if (entry === undefined) {
    throw new Error(`角色集合 ${roles.join('/')} 的助手白名单中缺少 ${pageId}`)
  }
  return entry
}

describe('assistantTargets：注册表派生 ∩ 当前用户权限（IA:374）', () => {
  it('未登录（空角色集合）不返回任何目标', () => {
    expect(assistantTargets([])).toEqual([])
    expect(assistantTargetPaths([])).toEqual([])
  })

  it('IA:373 点名的六条白名单页在具备权限的角色集合里均出现', () => {
    for (const page of IA_WHITELIST_PAGES) {
      const targets = assistantTargets(page.roles)
      expect(pageIdsOf(targets)).toContain(page.pageId)
      expect(assistantTargetPaths(page.roles)).toContain(page.path)
      const entry = targetOf(page.pageId, page.roles)
      expect(entry.name).toBe(page.name)
      expect(entry.path).toBe(page.path)
    }
  })

  it('白名单就是注册表选择器的结果，不另建第二份清单', () => {
    const roleSets: readonly (readonly Role[])[] = [
      [],
      [Role.CONSUMER],
      [Role.MERCHANT],
      [Role.REGULATOR],
      [Role.OPERATOR],
      [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR],
      ALL_ROLES,
    ]
    for (const roles of roleSets) {
      expect(assistantTargets(roles)).toEqual(assistantWhitelistFor(roles))
      expect(assistantTargetPaths(roles)).toEqual(
        assistantWhitelistFor(roles).map((entry) => entry.path),
      )
      for (const entry of assistantTargets(roles)) {
        expect(entry.assistantWhitelist).toBe(true)
        expect(entry.path).not.toBeNull()
      }
      for (const path of assistantTargetPaths(roles)) {
        expect(path.startsWith('/')).toBe(true)
      }
    }
  })

  it('越权过滤：消费端拿不到经营 / 监管 / 运营的白名单页', () => {
    const consumerIds = pageIdsOf(assistantTargets([Role.CONSUMER]))
    const consumerPaths = assistantTargetPaths([Role.CONSUMER])

    // IA:374 的动态过滤：未持有的能力域白名单页不出现
    for (const pageId of ['M-10', 'R-05', 'R-12', 'O-01']) {
      expect(consumerIds).not.toContain(pageId)
    }
    for (const path of ['/manage/payroll', '/supervise/alerts', '/supervise/tickets', '/ops']) {
      expect(consumerPaths).not.toContain(path)
    }
    // 消费端只剩共享能力域的两条（S-02、S-06 在 IA 第 7 列为「全员」）
    expect(consumerIds).toEqual(['S-02', 'S-06'])
  })

  it('越权过滤：经营端拿不到监管 / 运营的白名单页', () => {
    const merchantIds = pageIdsOf(assistantTargets([Role.MERCHANT]))
    expect(merchantIds).toContain('M-10')
    for (const pageId of ['R-05', 'R-12', 'O-01']) {
      expect(merchantIds).not.toContain(pageId)
    }
    // 共享能力域对任一已登录角色可见，经营端保留 S-02、S-06
    expect(assistantTargetPaths([Role.MERCHANT])).toEqual([
      '/shops/:id',
      '/trace/:code',
      '/manage/payroll',
    ])
  })

  it('多角色并集：消费 + 经营 + 监管同时拿到三端白名单页，未持有的运营端仍被过滤', () => {
    const ids = pageIdsOf(assistantTargets([Role.CONSUMER, Role.MERCHANT, Role.REGULATOR]))
    for (const expected of ['S-02', 'S-06', 'M-10', 'R-05', 'R-12']) {
      expect(ids).toContain(expected)
    }
    expect(ids).not.toContain('O-01')
  })
})

describe('isAssistantTarget：平台内路径精确匹配（IA:374-375）', () => {
  it('白名单内：模板形态与具体 id 形态都命中', () => {
    expect(isAssistantTarget('/shops/:id', [Role.CONSUMER])).toBe(true)
    expect(isAssistantTarget('/shops/shop_0001', [Role.CONSUMER])).toBe(true)
    expect(isAssistantTarget('/trace/:code', [Role.CONSUMER])).toBe(true)
    expect(isAssistantTarget('/trace/TRC-20260101', [Role.CONSUMER])).toBe(true)
    expect(isAssistantTarget('/manage/payroll', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/supervise/alerts', [Role.REGULATOR])).toBe(true)
    expect(isAssistantTarget('/supervise/tickets', [Role.REGULATOR])).toBe(true)
    expect(isAssistantTarget('/ops', [Role.OPERATOR])).toBe(true)
  })

  it('白名单内：查询串、哈希与尾斜杠按路由匹配口径规整后仍命中', () => {
    expect(isAssistantTarget('/manage/payroll?from=assistant', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/manage/payroll#top', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/ops/', [Role.OPERATOR])).toBe(true)
  })

  it('白名单外：同域但未标注「白名单可跳」的页返回 false', () => {
    // S-01 /shops 与 S-03 /shops/:id/prices 都未标注白名单，不得因前缀相同而放行
    expect(isAssistantTarget('/shops', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/shops/shop_0001/prices', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/workspace', [Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/manage/payroll/gig', [Role.MERCHANT])).toBe(false)
    // R-13 详情页是另一条路由（/supervise/tickets/:id），不是 R-12 白名单页
    expect(isAssistantTarget('/supervise/tickets/T-0001', [Role.REGULATOR])).toBe(false)
  })

  it('越权目标在过滤后不可达（spec「无权限目标被过滤」）', () => {
    expect(isAssistantTarget('/manage/payroll', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/supervise/alerts', [Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/supervise/tickets', [Role.CONSUMER, Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/ops', [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR])).toBe(false)
    // 正向对照：共享能力域对所有已登录角色可达
    expect(isAssistantTarget('/shops/shop_0001', [Role.MERCHANT])).toBe(true)
  })

  it('外部链接、协议相对地址与脚本协议一律不可达', () => {
    for (const path of [
      'https://evil.example/ops',
      'http://evil.example/trace/x',
      '//evil.example/ops',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'ops',
      '',
    ]) {
      expect(isAssistantTarget(path, ALL_ROLES)).toBe(false)
    }
  })

  it('未登录时任何路径都不是助手目标', () => {
    for (const page of IA_WHITELIST_PAGES) {
      expect(isAssistantTarget(page.path, [])).toBe(false)
    }
  })
})

describe('confirmAssistantJump：跳转前二次确认（IA:374-375）', () => {
  it('用户取消 → 返回 false，且函数自身不导航', () => {
    const entry = targetOf('M-10', [Role.MERCHANT])
    const messages: string[] = []
    const confirm = vi.fn((message: string) => {
      messages.push(message)
      return false
    })

    const before = window.location.href
    expect(confirmAssistantJump(entry, confirm)).toBe(false)

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(messages).toHaveLength(1)
    // 纯确认函数：返回 false 即取消，页面地址不变（跳转由调用方在 true 之后发起）
    expect(window.location.href).toBe(before)
  })

  it('用户确认 → 返回 true，文案含目标页名（六条白名单页逐条）', () => {
    for (const page of IA_WHITELIST_PAGES) {
      const messages: string[] = []
      const confirm = vi.fn((message: string) => {
        messages.push(message)
        return true
      })

      expect(confirmAssistantJump(targetOf(page.pageId, page.roles), confirm)).toBe(true)
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(messages).toHaveLength(1)
      expect(messages[0]).toContain(page.name)
    }
  })

  it('非白名单条目（S-01 /shops）不弹确认、直接返回 false', () => {
    // 真实反例：IA:204 的 S-01 说明列未标注「白名单可跳」，注册表据此 assistantWhitelist = false
    const s01 = ROUTE_REGISTRY.find((entry) => entry.pageId === 'S-01')
    if (s01 === undefined) throw new Error('注册表中缺少 S-01')
    expect(s01.name).toBe('商户搜索/列表')
    expect(s01.path).toBe('/shops')
    expect(s01.assistantWhitelist).toBe(false)

    const messages: string[] = []
    const confirm = vi.fn((message: string) => {
      messages.push(message)
      return true
    })

    expect(confirmAssistantJump(s01, confirm)).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(messages).toEqual([])

    // 收紧不得过头：同一条真实的 S-02 白名单条目仍正常走确认
    const whitelisted = targetOf('S-02', [Role.CONSUMER])
    expect(confirmAssistantJump(whitelisted, confirm)).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(messages[0]).toContain(whitelisted.name)
  })

  it('外部链接不弹二次确认、直接返回 false', () => {
    const base = targetOf('M-10', [Role.MERCHANT])
    const messages: string[] = []
    const confirm = vi.fn((message: string) => {
      messages.push(message)
      return true
    })

    for (const path of [
      'https://evil.example/manage/payroll',
      '//evil.example/manage/payroll',
      'javascript:alert(1)',
      'manage/payroll',
    ]) {
      expect(confirmAssistantJump({ ...base, path }, confirm)).toBe(false)
    }
    // G-10 助手自身这类「非独立路由」（path 为 null）同样不弹确认
    expect(confirmAssistantJump({ ...base, path: null }, confirm)).toBe(false)

    expect(confirm).not.toHaveBeenCalled()
    expect(messages).toEqual([])
  })
})