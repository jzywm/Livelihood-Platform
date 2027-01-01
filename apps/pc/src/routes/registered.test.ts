/**
 * 平台内路径判定单测（tasks 1.2）。
 *
 * 期望值来源：`apps/docs/页面清单与信息架构.md` §3 的建议路由栏（S-01 `/shops`、S-02 `/shops/:id`、
 * S-03 `/shops/:id/prices`、S-06 `/trace/:code`、M-10 `/manage/payroll`、M-39 `/manage/freight/orders/:id`、
 * O-01 `/ops`、D-02 `/rider/orders/:id`）与 design.md D2 登记的基础设施路由（`/login` alias、
 * `/supervise/data-demo` demo）。下表逐条手抄 IA / 设计原文，不从实现常量反抄——判定逻辑或注册表
 * 改错时本表保持原文口径，测试即红。
 *
 * 一处与任务书字面不同的口径（以注册表原文为准）：`/shops/s_1/prices` **是**平台内路径，
 * 它命中 S-03 自己的模板 `/shops/:id/prices`；任务书把它列为「未知路径」应是借用了助手白名单的
 * 用例（白名单只含 S-02，不含 S-03），不能据此把已登记页面判成非平台路由。
 * 「动态段只匹配单个路径段」用真正未登记的深层路径（`/shops/s_1/reviews`）锁定。
 */
import { describe, expect, it } from 'vitest'
import { INFRA_ROUTES, outOfScopeRoute, routableRoutes } from './registry'
import { isPlatformRoute, matchesPathTemplate } from './registered'

/** 逐条断言一组路径的判定结果，失败时带上具体路径（便于定位是哪条漂移） */
function expectAll(paths: readonly string[], expected: boolean): void {
  for (const path of paths) {
    expect(isPlatformRoute(path), `isPlatformRoute(${JSON.stringify(path)})`).toBe(expected)
  }
}

describe('isPlatformRoute：页面精确路径（IA §3 + D31 新增）', () => {
  it('注册表中无动态段的页面路径命中', () => {
    expectAll(
      [
        '/', // G-03 首页
        '/auth/login', // G-01 登录 / 注册
        '/me/account', // G-06 个人中心·账号与安全
        '/shops', // S-01 商户搜索/列表
        '/manage/payroll', // M-10 工资代付
        '/manage/seckill', // M-41 秒杀活动配置（D31 新增，design.md D3）
        '/supervise', // R-01 监管工作台
        '/supervise/rankings', // R-22 红黑榜管理（D31 新增，design.md D3）
        '/ops', // O-01 配送运营工作台
        '/rider', // D-01 骑手工作台
      ],
      true,
    )
  })
})

describe('isPlatformRoute：模板动态段的具体值（IA §3）', () => {
  it('`:id` / `:code` 段匹配单个路径段', () => {
    expectAll(
      [
        '/shops/s_1', // S-02 /shops/:id
        '/trace/TRC-1', // S-06 /trace/:code
        '/manage/freight/orders/o_1', // M-39 /manage/freight/orders/:id
        '/rider/orders/ord_1', // D-02 /rider/orders/:id
      ],
      true,
    )
  })

  it('动态段不吞掉后续路径段：未登记的深层路径不算平台路由', () => {
    // S-02 是 /shops/:id；/shops/s_1/reviews 不是任何条目（S-03 是 /shops/:id/prices，不是通配）
    expectAll(['/shops/s_1/reviews', '/shops/s_1/prices/extra', '/trace/TRC-1/history'], false)
  })

  it('/shops/s_1/prices 命中 S-03 自己的模板，是已登记页面', () => {
    // 任务书把它列为未知路径；注册表 S-03 明确登记 /shops/:id/prices，故这里按原文判 true
    expectAll(['/shops/s_1/prices'], true)
  })
})

describe('isPlatformRoute：基础设施路由（design.md D2）', () => {
  it('/login 别名与 /supervise/data-demo 样例路由都是平台内路径', () => {
    expectAll(['/login', '/supervise/data-demo'], true)
  })

  it('基础设施路径按整条精确比较，不做前缀放行', () => {
    expectAll(['/loginx', '/login/help', '/supervise/data-demo/extra'], false)
  })
})

describe('isPlatformRoute：未知路径', () => {
  it('未登记的一次性路径返回 false', () => {
    expectAll(
      [
        '/no-such-page',
        '/manage/payroll/gig/extra', // M-11 是 /manage/payroll/gig，不是前缀通配
        '/shops-list', // 前缀相同但不是 S-01
      ],
      false,
    )
  })
})

describe('isPlatformRoute：外部与危险目标', () => {
  it('外部 URL、协议相对地址、脚本协议、兜底段一律 false', () => {
    expectAll(
      [
        'https://evil',
        'http://evil/shops',
        '//evil',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'mailto:someone@example.com',
        '*',
        '', // 空串
        '   ', // 纯空白（规整后为空）
        '/shops\\s_1', // 反斜杠变体
        '/sho\u0000ps', // 内嵌控制字符
      ],
      false,
    )
  })
})

describe('isPlatformRoute：查询串与尾斜杠', () => {
  it('查询串、哈希、尾斜杠按路由匹配口径归一再判定', () => {
    expectAll(
      [
        '/manage/payroll?x=1',
        '/ops/',
        '/login/?next=/shops',
        '/supervise/data-demo#demo',
        '/shops/s_1/?tab=archive',
      ],
      true,
    )
  })

  it('去掉查询串后仍未登记的路径不因查询串而放行', () => {
    expectAll(['/no-such-page?x=1', '/shops/s_1/reviews#top', '/loginx?next=/shops'], false)
  })
})

describe('路径集合口径（tasks 1.3、spec「注册表条目声明交付归属」）', () => {
  it('可路由条目 20 条、基础设施路由 2 条', () => {
    // 17 = 交付归属 in-scope 的 13 条里 12 条有独立路由（G-10 无 path）+ base 5 条。
    // 任务书写的「18」把 G-10（无独立路由）与 ADR 里的「异常页」（注册表无条目）也算了进去；
    // 111 条注册表条目中由 PC 承载且可直达的只有这 17 条，结论由 registry.ts 单一事实源派生。
    // 相比本变更前的 16 条，+1 来自 add-profile-management-page 的 G-08 画像管理页
    // （任务 1.2：由非 PC 承载改为 in-scope 并受 CONSUMER 角色守卫）。
    expect(routableRoutes()).toHaveLength(20)
    // 固定 pageId 集合断言（不再用 isRoutableEntry 自证循环，强覆盖见 registry.test 的交付归属用例）
    expect(routableRoutes().map((entry) => entry.pageId)).toEqual([
      'G-01',
      'G-03',
      'G-08',
      'S-01',
      'S-02',
      'S-04',
      'M-01',
      'M-02',
      'M-03',
      'M-04',
      'M-22',
      'M-25',
      'M-41',
      'R-01',
      'R-02',
      'R-03',
      'R-04',
      'R-11',
      'R-22',
      'R-23',
    ])
    expect(INFRA_ROUTES).toHaveLength(2)
  })

  it('每条可路由条目的 path 都是平台内路径', () => {
    for (const entry of routableRoutes()) {
      expect(entry.path).not.toBeNull()
      expect(isPlatformRoute(entry.path ?? ''), `${entry.pageId} ${entry.path ?? ''}`).toBe(true)
    }
  })

  it('非 PC 承载的已登记路径仍算平台内路径（兜底页据它呈现承载说明）', () => {
    // spec「非 PC 承载路径呈现承载说明」：命中注册表但 out-of-scope → 说明页；
    // 完全未登记 → 「页面不存在」。两种落空靠 outOfScopeRoute 区分，不靠 isPlatformRoute 缩小范围。
    expect(outOfScopeRoute('/market')?.pageId).toBe('S-17')
    expect(isPlatformRoute('/market')).toBe(true)
    expect(outOfScopeRoute('/no-such-page')).toBeUndefined()
    expect(isPlatformRoute('/no-such-page')).toBe(false)
  })
})

/**
 * GAP 5 / R10：`outOfScopeRoute` 复用 `registered.ts` 的模板匹配，
 * 已登记 out-of-scope 动态模板的实例路径也能命中承载说明；未登记路径仍为 undefined。
 * 尾斜杠变体由 `normalizePlatformPath`（`isPlatformRoute` 的共用规整）归一，因此 `/market/` 命中——
 * 这是既有规整语义的自然结果，本组未新增任何归一化逻辑。
 */
describe('outOfScopeRoute 复用模板匹配（GAP 5、R10）', () => {
  it('已登记 out-of-scope 动态模板的实例路径命中', () => {
    expect(outOfScopeRoute('/manage/batches/b_1')?.pageId).toBe('M-21')
    expect(outOfScopeRoute('/market/products/p_1')?.pageId).toBe('S-18')
  })

  it('尾斜杠变体按既有 normalizePlatformPath 语义命中', () => {
    expect(outOfScopeRoute('/market/')?.pageId).toBe('S-17')
  })

  it('未登记路径与 PC 承载条目返回 undefined', () => {
    for (const path of ['/no-such-page', '/manage/batches/b_1/reviews', '/shops/s_1', '']) {
      expect(outOfScopeRoute(path), `${path} 不应命中承载说明`).toBeUndefined()
    }
  })

  it('matchesPathTemplate 与 isPlatformRoute 共用同一套口径（回归）', () => {
    // 动态段单段匹配；外部地址不命中；isPlatformRoute 的既有行为不变
    expect(matchesPathTemplate('/manage/batches/:id', '/manage/batches/b_1')).toBe(true)
    expect(matchesPathTemplate('/manage/batches/:id', '/manage/batches/b_1/reviews')).toBe(false)
    expect(matchesPathTemplate('/shops/:id', '/shops/s_1')).toBe(true)
    expect(matchesPathTemplate('/me/account', 'https://evil.example/me/account')).toBe(false)
    expect(isPlatformRoute('/shops/s_1')).toBe(true)
    expect(isPlatformRoute('/shops/s_1/reviews')).toBe(false)
  })
})
