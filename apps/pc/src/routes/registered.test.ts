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
import { isPlatformRoute } from './registered'

/** 逐条断言一组路径的判定结果，失败时带上具体路径（便于定位是哪条漂移） */
function expectAll(paths: readonly string[], expected: boolean): void {
  for (const path of paths) {
    expect(isPlatformRoute(path), `isPlatformRoute(${JSON.stringify(path)})`).toBe(expected)
  }
}

describe('isPlatformRoute：页面精确路径（IA §3）', () => {
  it('注册表中无动态段的页面路径命中', () => {
    expectAll(
      [
        '/', // G-03 首页
        '/auth/login', // G-01 登录 / 注册
        '/me/account', // G-06 个人中心·账号与安全
        '/shops', // S-01 商户搜索/列表
        '/manage/payroll', // M-10 工资代付
        '/supervise', // R-01 监管工作台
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