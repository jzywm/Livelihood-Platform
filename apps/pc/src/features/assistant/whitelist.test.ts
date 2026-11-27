/**
 * 助手 J-02 白名单单测（tasks 3.2，design.md D5、裁决 R9）。
 *
 * 口径：白名单 = PC 主线（`delivery === 'in-scope'`）∩ 注册表标注可跳（`assistantWhitelist`）
 * ∩ 当前用户可进入（`canEnterScope`）。因此：
 * - 主线条目里重标注可跳的 6 条（M-01、M-22、M-25、R-01、R-02、R-11）是唯一候选；
 * - 技术底座 5 条（含原有白名单 S-02）与非 PC 承载条目（含原有 M-10 / R-05 / R-12 / O-01）
 *   一律不出现在后台角色白名单里。
 *
 * 下表逐条手抄注册表页面名与建议路由（不从实现常量反抄），注册表或过滤逻辑改错时本表保持原文口径，测试即红。
 */
import { describe, expect, it, vi } from 'vitest'
import { Role } from '@minsheng/shared'
import {
  assistantTargetPaths,
  assistantTargets,
  confirmAssistantJump,
  findAssistantTarget,
  isAssistantTarget,
} from './whitelist'
import { assistantWhitelistFor, ROUTE_REGISTRY } from '../../routes/registry'
import type { RouteEntry } from '../../routes/registry'

/** 一条 PC 主线白名单页：页面编号、页面名、建议路由、有权进入的角色集合 */
interface InScopeWhitelistPage {
  readonly pageId: string
  readonly name: string
  readonly path: string
  readonly roles: readonly Role[]
}

/** R9 裁决的 6 条主线条目（经营 3 条 + 监管 3 条） */
const IN_SCOPE_WHITELIST_PAGES: readonly InScopeWhitelistPage[] = [
  { pageId: 'M-01', name: '经营工作台', path: '/workspace', roles: [Role.MERCHANT] },
  { pageId: 'M-22', name: '商品上架管理', path: '/manage/products', roles: [Role.MERCHANT] },
  {
    pageId: 'M-25',
    name: '订单管理（发货/收款/退货）',
    path: '/manage/orders',
    roles: [Role.MERCHANT],
  },
  { pageId: 'R-01', name: '监管工作台', path: '/supervise', roles: [Role.REGULATOR] },
  { pageId: 'R-02', name: '全量档案核验', path: '/supervise/archives', roles: [Role.REGULATOR] },
  { pageId: 'R-11', name: '资金流水审计', path: '/supervise/funds', roles: [Role.REGULATOR] },
]

/** 技术底座 5 条（design.md D1 / D7：撤出白名单） */
const BASE_PAGE_IDS_TO_ABSENT: readonly string[] = ['G-01', 'G-03', 'S-01', 'S-02', 'S-04']

/** 原有 6 条白名单（S-02 属底座，其余非 PC 承载）：字段值保留，但都被 delivery 过滤自然失效 */
const LEGACY_WHITELIST_IDS: readonly string[] = ['S-02', 'S-06', 'M-10', 'R-05', 'R-12', 'O-01']

/** 六方角色全持有：证明白名单不是静态全量 */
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

describe('assistantTargets：PC 主线 ∩ 当前用户权限（design.md D5、R9）', () => {
  it('未登录（空角色集合）不返回任何目标', () => {
    expect(assistantTargets([])).toEqual([])
    expect(assistantTargetPaths([])).toEqual([])
  })

  it('6 条主线白名单页在具备权限的角色集合里均出现，页面名与路径逐条一致', () => {
    for (const page of IN_SCOPE_WHITELIST_PAGES) {
      const targets = assistantTargets(page.roles)
      expect(pageIdsOf(targets)).toContain(page.pageId)
      expect(assistantTargetPaths(page.roles)).toContain(page.path)
      const entry = targetOf(page.pageId, page.roles)
      expect(entry.name).toBe(page.name)
      expect(entry.path).toBe(page.path)
      expect(entry.delivery).toBe('in-scope')
    }
  })

  it('白名单就是注册表选择器的结果，不另建第二份清单', () => {
    const roleSets: readonly (readonly Role[])[] = [
      [],
      [Role.CONSUMER],
      [Role.MERCHANT],
      [Role.SUPPLIER],
      [Role.REGULATOR],
      [Role.OPERATOR],
      [Role.WORKER],
      [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR],
      ALL_ROLES,
    ]
    for (const roles of roleSets) {
      expect(assistantTargets(roles)).toEqual(assistantWhitelistFor(roles))
      expect(assistantTargetPaths(roles)).toEqual(
        assistantWhitelistFor(roles).map((entry) => entry.path),
      )
      for (const entry of assistantTargets(roles)) {
        expect(entry.delivery).toBe('in-scope')
        expect(entry.assistantWhitelist).toBe(true)
        expect(entry.path).not.toBeNull()
      }
      for (const path of assistantTargetPaths(roles)) {
        expect(path.startsWith('/')).toBe(true)
      }
    }
  })

  it('后台角色白名单不含技术底座 5 条与任何原有非 PC 承载白名单页', () => {
    for (const roles of [[Role.MERCHANT], [Role.SUPPLIER], [Role.REGULATOR]] as const) {
      const ids = pageIdsOf(assistantTargets(roles))
      for (const baseId of BASE_PAGE_IDS_TO_ABSENT) {
        expect(ids, `后台角色白名单不应出现技术底座 ${baseId}`).not.toContain(baseId)
      }
      for (const legacyId of LEGACY_WHITELIST_IDS) {
        expect(ids, `后台角色白名单不应出现非 PC 承载 ${legacyId}`).not.toContain(legacyId)
      }
    }
  })

  it('经营端恰为 M-01 / M-22 / M-25，监管端恰为 R-01 / R-02 / R-11', () => {
    expect(pageIdsOf(assistantTargets([Role.MERCHANT]))).toEqual(['M-01', 'M-22', 'M-25'])
    expect(pageIdsOf(assistantTargets([Role.SUPPLIER]))).toEqual(['M-01', 'M-22', 'M-25'])
    expect(pageIdsOf(assistantTargets([Role.REGULATOR]))).toEqual(['R-01', 'R-02', 'R-11'])
  })

  it('消费 / 运营 / 骑手角色没有 PC 主线可跳目标', () => {
    for (const role of [Role.CONSUMER, Role.OPERATOR, Role.WORKER]) {
      expect(assistantTargets([role])).toEqual([])
    }
  })

  it('越权过滤：经营端拿不到监管白名单，监管端拿不到经营白名单', () => {
    const merchantIds = pageIdsOf(assistantTargets([Role.MERCHANT]))
    const regulatorIds = pageIdsOf(assistantTargets([Role.REGULATOR]))
    for (const pageId of ['R-01', 'R-02', 'R-11']) expect(merchantIds).not.toContain(pageId)
    for (const pageId of ['M-01', 'M-22', 'M-25']) expect(regulatorIds).not.toContain(pageId)
  })

  it('多角色并集：经营 + 监管 6 条全量，未持有的运营 / 消费端不额外追加', () => {
    const ids = pageIdsOf(assistantTargets([Role.CONSUMER, Role.MERCHANT, Role.REGULATOR]))
    expect(ids).toEqual(['M-01', 'M-22', 'M-25', 'R-01', 'R-02', 'R-11'])
    expect(ids).not.toContain('O-01')
    expect(ids).not.toContain('S-02')
  })
})

describe('isAssistantTarget：平台内路径精确匹配（IA:374-375）', () => {
  it('白名单内：模板形态与具体形态都命中', () => {
    expect(isAssistantTarget('/workspace', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/manage/products', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/manage/orders', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/supervise', [Role.REGULATOR])).toBe(true)
    expect(isAssistantTarget('/supervise/archives', [Role.REGULATOR])).toBe(true)
    expect(isAssistantTarget('/supervise/funds', [Role.REGULATOR])).toBe(true)
    expect(isAssistantTarget('/workspace', [Role.SUPPLIER])).toBe(true)
  })

  it('白名单内：查询串、哈希与尾斜杠按路由匹配口径规整后仍命中', () => {
    expect(isAssistantTarget('/manage/products?from=assistant', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/manage/orders#top', [Role.MERCHANT])).toBe(true)
    expect(isAssistantTarget('/supervise/', [Role.REGULATOR])).toBe(true)
  })

  it('白名单外：技术底座与非 PC 承载的老白名单页返回 false', () => {
    // S-01 /shops、S-02 /shops/:id 属技术底座；M-10、R-05 属非 PC 承载
    expect(isAssistantTarget('/shops', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/shops/shop_0001', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/manage/payroll', [Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/supervise/alerts', [Role.REGULATOR])).toBe(false)
    // 主线里未标注可跳的条目同样不是目标
    expect(isAssistantTarget('/manage/seckill', [Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/supervise/rankings', [Role.REGULATOR])).toBe(false)
    // 只做整条匹配，不做前缀匹配
    expect(isAssistantTarget('/manage/products/p_1', [Role.MERCHANT])).toBe(false)
  })

  it('越权目标在过滤后不可达（spec「无权限目标被过滤」）', () => {
    expect(isAssistantTarget('/manage/products', [Role.CONSUMER])).toBe(false)
    expect(isAssistantTarget('/supervise/archives', [Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/supervise/funds', [Role.CONSUMER, Role.MERCHANT])).toBe(false)
    expect(isAssistantTarget('/workspace', [Role.REGULATOR])).toBe(false)
    // 正向对照：经营端对自己的目标仍可达
    expect(isAssistantTarget('/workspace', [Role.MERCHANT])).toBe(true)
  })

  it('外部链接、协议相对地址与脚本协议一律不可达', () => {
    for (const path of [
      'https://evil.example/workspace',
      'http://evil.example/manage/products',
      '//evil.example/supervise',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'manage/products',
      '',
    ]) {
      expect(isAssistantTarget(path, ALL_ROLES)).toBe(false)
    }
  })

  it('未登录时任何路径都不是助手目标', () => {
    for (const page of IN_SCOPE_WHITELIST_PAGES) {
      expect(isAssistantTarget(page.path, [])).toBe(false)
    }
  })
})

describe('findAssistantTarget：白名单反查条目（design.md D4）', () => {
  it('命中白名单：返回注册表条目本身，页面名与路径取自注册表', () => {
    for (const page of IN_SCOPE_WHITELIST_PAGES) {
      const found = findAssistantTarget(page.path, page.roles)
      expect(found, `${page.pageId} 应能被反查到`).not.toBeNull()
      expect(found?.pageId).toBe(page.pageId)
      expect(found?.name).toBe(page.name)
      expect(found?.path).toBe(page.path)
      // 与注册表选择器同源：反查结果就是白名单里那一条，不是另建的清单
      expect(found).toEqual(targetOf(page.pageId, page.roles))
    }
  })

  it('命中白名单：查询串、哈希与尾斜杠规整后仍返回同一条目', () => {
    const products = targetOf('M-22', [Role.MERCHANT])
    for (const path of [
      '/manage/products?from=assistant&tab=on',
      '/manage/products#top',
      '/manage/products/?from=assistant',
      '/manage/products/',
    ]) {
      expect(findAssistantTarget(path, [Role.MERCHANT])).toEqual(products)
    }
    expect(findAssistantTarget('/supervise/funds#flow', [Role.REGULATOR])).toEqual(
      targetOf('R-11', [Role.REGULATOR]),
    )
  })

  it('模板路径 /shops/:id 与具体路径 /shops/shop_1 都不命中（S-02 属技术底座，R9 已撤出白名单）', () => {
    // 先证明注册表里确有该动态模板：不命中不是因为条目不存在，而是被 delivery 硬过滤
    const s02 = ROUTE_REGISTRY.find((entry) => entry.pageId === 'S-02')
    expect(s02?.path).toBe('/shops/:id')
    expect(s02?.delivery).toBe('base')
    expect(s02?.assistantWhitelist).toBe(true)
    for (const path of ['/shops/:id', '/shops/shop_1', '/shops/shop_1?from=assistant']) {
      expect(findAssistantTarget(path, ALL_ROLES)).toBeNull()
    }
    // 非 PC 承载的动态模板（S-06 /trace/:code）同样不在白名单
    expect(findAssistantTarget('/trace/code_1', ALL_ROLES)).toBeNull()
  })

  it('外部链接与非平台内路径返回 null（IA:375「不对外链」）', () => {
    for (const path of [
      'https://evil.example/workspace',
      'http://evil.example/manage/products',
      '//evil.example/supervise',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'mailto:ops@example.com',
      'manage/products',
      '',
      '   ',
    ]) {
      expect(findAssistantTarget(path, ALL_ROLES)).toBeNull()
    }
  })

  it('越权角色返回 null，正向对照仍命中', () => {
    expect(findAssistantTarget('/manage/products', [Role.CONSUMER])).toBeNull()
    expect(findAssistantTarget('/supervise/archives', [Role.MERCHANT])).toBeNull()
    expect(findAssistantTarget('/workspace', [Role.REGULATOR])).toBeNull()
    expect(findAssistantTarget('/supervise', [Role.MERCHANT, Role.SUPPLIER])).toBeNull()
    // 正向对照：同一路径在自己的角色集合下可反查到条目
    expect(findAssistantTarget('/manage/products', [Role.MERCHANT])).not.toBeNull()
    expect(findAssistantTarget('/workspace', [Role.SUPPLIER])).toEqual(
      targetOf('M-01', [Role.SUPPLIER]),
    )
  })

  it('未命中路径与未登录返回 null', () => {
    for (const path of [
      '/',
      '/shops',
      '/manage/payroll',
      '/supervise/alerts',
      '/manage/seckill',
      '/manage/products/p_1',
      '/workspacex',
      '/unknown/page',
    ]) {
      expect(findAssistantTarget(path, ALL_ROLES)).toBeNull()
    }
    for (const page of IN_SCOPE_WHITELIST_PAGES) {
      expect(findAssistantTarget(page.path, [])).toBeNull()
    }
  })

  it('与 isAssistantTarget 判定一致（命中、越权、外部链接、未命中逐条对照）', () => {
    const roleSets: readonly (readonly Role[])[] = [
      [],
      [Role.CONSUMER],
      [Role.MERCHANT],
      [Role.SUPPLIER],
      [Role.REGULATOR],
      [Role.OPERATOR],
      [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR],
      ALL_ROLES,
    ]
    const paths: readonly string[] = [
      ...IN_SCOPE_WHITELIST_PAGES.map((page) => page.path),
      '/shops/:id',
      '/shops/shop_1',
      '/manage/products?from=assistant',
      '/manage/orders#top',
      '/supervise/',
      '/manage/products/p_1',
      '/manage/payroll',
      '/supervise/alerts',
      '/',
      'https://evil.example/workspace',
      '//evil.example/supervise',
      'javascript:alert(1)',
      'manage/products',
      '',
    ]
    for (const roles of roleSets) {
      for (const path of paths) {
        const found = findAssistantTarget(path, roles)
        expect(isAssistantTarget(path, roles)).toBe(found !== null)
        if (found !== null) {
          // 反查到的条目必须真的在当前角色白名单里，且其路径模板就在白名单路径集合中
          expect(assistantTargets(roles)).toContain(found)
          expect(found.path).not.toBeNull()
          expect(assistantTargetPaths(roles)).toContain(found.path)
        }
      }
    }
  })
})

describe('confirmAssistantJump：跳转前二次确认（IA:374-375）', () => {
  it('用户取消 → 返回 false，且函数自身不导航', () => {
    const entry = targetOf('M-22', [Role.MERCHANT])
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

  it('用户确认 → 返回 true，文案含目标页名（6 条白名单页逐条）', () => {
    for (const page of IN_SCOPE_WHITELIST_PAGES) {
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

  it('技术底座 / 非 PC 承载条目即使字段标了可跳也不弹确认（delivery 是硬过滤）', () => {
    const messages: string[] = []
    const confirm = vi.fn((message: string) => {
      messages.push(message)
      return true
    })

    // S-02 仍保留 assistantWhitelist: true 字段值，但属技术底座
    const s02 = ROUTE_REGISTRY.find((entry) => entry.pageId === 'S-02')
    if (s02 === undefined) throw new Error('注册表中缺少 S-02')
    expect(s02.delivery).toBe('base')
    expect(s02.assistantWhitelist).toBe(true)
    expect(confirmAssistantJump(s02, confirm)).toBe(false)

    // M-10 仍保留 assistantWhitelist: true 字段值，但属非 PC 承载
    const m10 = ROUTE_REGISTRY.find((entry) => entry.pageId === 'M-10')
    if (m10 === undefined) throw new Error('注册表中缺少 M-10')
    expect(m10.delivery).toBe('out-of-scope')
    expect(confirmAssistantJump(m10, confirm)).toBe(false)

    expect(confirm).not.toHaveBeenCalled()
    expect(messages).toEqual([])
  })

  it('非白名单条目（S-01 /shops）不弹确认、直接返回 false', () => {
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

    // 收紧不得过头：同一条真实的主线白名单条目仍正常走确认
    const whitelisted = targetOf('M-25', [Role.MERCHANT])
    expect(confirmAssistantJump(whitelisted, confirm)).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(messages[0]).toContain(whitelisted.name)
  })

  it('外部链接与无独立路由的条目不弹二次确认、直接返回 false', () => {
    const base = targetOf('M-22', [Role.MERCHANT])
    const messages: string[] = []
    const confirm = vi.fn((message: string) => {
      messages.push(message)
      return true
    })

    for (const path of [
      'https://evil.example/manage/products',
      '//evil.example/manage/products',
      'javascript:alert(1)',
      'manage/products',
    ]) {
      expect(confirmAssistantJump({ ...base, path }, confirm)).toBe(false)
    }
    // G-10 助手自身这类「非独立路由」（path 为 null）同样不弹确认
    expect(confirmAssistantJump({ ...base, path: null }, confirm)).toBe(false)

    expect(confirm).not.toHaveBeenCalled()
    expect(messages).toEqual([])
  })
})
