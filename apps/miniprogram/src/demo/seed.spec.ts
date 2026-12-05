/**
 * 演示通道不再服务 P-09 的守卫用例(implement-delivery-realtime 8.1 收口;R11)。
 *
 * 8.1 之后 DELIVERY 两条 operation 已由服务落地、P-09 改打真接口,因此演示路由表与演示块
 * 都必须为空,`matchDemoRoute` 对这两条路径返回 `null`;演示构建器(`demo/data.ts`,含写死的占位骑手名)整块删除,本文件不再以它作夹具。
 *
 * 原文件的四条用例前提已消失,随构建器一并删除(理由与替代断言见 G7 交付说明):
 * - 「演示序列是 5~8 站的固定种子…」→ 序列本身已删除,无对象;
 * - 「连续两次 rider-location 返回不同坐标…」→ 路由已删除;
 * - 「track 的点与 rider-location 序列同源…」→ 路由已删除;
 * - 「走完末站后停在终点…」→ 末站 422 由服务侧覆盖(spec「送达后立即切断」),客户端侧由
 *   `pages/logistics/use-logistics.spec.ts`「422 + 3007 后停止请求、清空上一次经纬度…」断言。
 */

import { describe, expect, it } from 'vitest'
import { DEMO_BLOCKS, DEMO_ROUTES, DEMO_TRACE_ID, matchDemoRoute } from './routes'

const ORDER_ID = 'D-2026090801'

describe('演示通道不再服务 P-09', () => {
  it('路由表与演示块都为空,且 matchDemoRoute 不再命中 DELIVERY 两条路径', () => {
    expect(DEMO_ROUTES).toHaveLength(0)
    expect(DEMO_BLOCKS).toHaveLength(0)

    expect(matchDemoRoute('GET', `/delivery/orders/${ORDER_ID}/rider-location`)).toBeNull()
    expect(matchDemoRoute('GET', `/delivery/orders/${ORDER_ID}/track`)).toBeNull()

    // 链路标识常量保留(演示通道脚手架仍在),但本期没有任何演示信封使用它
    expect(DEMO_TRACE_ID.startsWith('demo-')).toBe(true)
  })
})
