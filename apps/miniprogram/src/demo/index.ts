/**
 * 演示数据通道的唯一入口(任务 2.1/2.2;spec「契约导出的演示数据与标注」;design.md D2)。
 *
 * 交付物三件:
 * 1. **可切换开关**:环境变量 `VITE_MP_DEMO_ENABLED`(只有字面量 `'true'` 生效,生产构建一律关闭,
 *    见 `switch.ts`);`installMiniProgramDataChannel()` 在应用启动时调用一次,按开关装配通道;
 * 2. **与真实传输同签名的演示通道**:命中演示路由时返回契约同形信封、不发请求;未命中回落真实适配器
 *    (`transport.ts` + `routes.ts`)。本期 `DEMO_ROUTES` 已收敛为空
 *    (implement-delivery-realtime 8.1:DELIVERY 两条 operation 落地、P-09 转真接口),
 *    因此演示通道恒回落真实适配器,页面一律打真接口;
 * 3. **「演示数据」标注与未联调元信息**:界面标注组件见 `src/components/demo/DemoBadge.vue`;
 *    `readDataChannelStatus()` 返回 `isDemo`,本期 `pendingBlocks` / `routes` 均为空
 *    (没有演示块,也没有演示覆盖;P-09 已转真接口,不再标「演示数据」)。
 *
 * 接线方式(页面零改动):
 * ```ts
 * // App.vue / 应用启动处 —— 与原来的 installMiniProgramTransport() 二选一
 * installMiniProgramDataChannel()
 * ```
 * 页面里仍然是 `request()` 或 `@minsheng/api-client` 的端点函数,开关切换不改页面代码。
 *
 * 为什么这里要自己拼一次真实适配器:1.2 组的 `installMiniProgramTransport()` 不返回适配器实例,
 * 而演示通道需要「演示优先 + 真实兜底」的同一个真实适配器。用的仍是同一个工厂
 * `createUniTransportAdapter` 与同一个换发钩子 `resolveRefreshedAccessToken`,
 * 没有第二套请求通道,也没有绕开 `setTransportAdapter` 注入链。
 */

import { setTransportAdapter } from '@minsheng/api-client'
import { installMiniProgramTransport } from '../request'
import { resolveRefreshedAccessToken } from '../request/session-hooks'
import { createUniTransportAdapter } from '../request/transport'
import { DEMO_SWITCH_ENV, isDemoEnabled } from './switch'
import { DEMO_BLOCKS, DEMO_ROUTE_META } from './routes'
import type { DemoBlockMeta, DemoRouteMeta } from './routes'
import { createDemoTransportAdapter } from './transport'

/** 数据通道的当前状态(交付汇总用) */
export interface DataChannelStatus {
  /** 本次运行是否在用演示数据(演示 / 真实的区分位) */
  readonly isDemo: boolean
  readonly mode: 'demo' | 'real'
  /** 打开演示通道的环境变量名;真实模式下为 null */
  readonly enabledBy: string | null
  /** 未联调块元信息(本期为空;P-09 已转真接口,不再登记) */
  readonly pendingBlocks: readonly DemoBlockMeta[]
  /** 演示通道覆盖的契约 operation(点验清单按此逐条核对) */
  readonly routes: readonly DemoRouteMeta[]
}

/** 读当前通道状态,不产生任何副作用 */
export const readDataChannelStatus = (): DataChannelStatus => {
  const demo = isDemoEnabled()
  return {
    isDemo: demo,
    mode: demo ? 'demo' : 'real',
    enabledBy: demo ? DEMO_SWITCH_ENV : null,
    pendingBlocks: DEMO_BLOCKS,
    routes: DEMO_ROUTE_META,
  }
}

/**
 * 按开关装配数据通道。须在首次请求前调用一次(重复调用等价于重新装配)。
 *
 * - 开关关闭 / 生产构建:装配真实适配器(等价于 `installMiniProgramTransport()`);
 * - 开关开启:装配「演示优先 + 真实兜底」的适配器;本期演示路由表为空,所有请求
 *   (含 DELIVERY 的 P-09、TRADE / PROD)都原样交给真实适配器。
 *
 * 注意:这里**不再**复位任何演示进度 —— 8.1 已把 P-09 的演示构建器与路由一起删除
 * (R11:`riderName` 的占位假名也不许留在生产代码链上),装配通道只做传输装配。
 */
export const installMiniProgramDataChannel = (): DataChannelStatus => {
  if (!isDemoEnabled()) {
    installMiniProgramTransport()
    return readDataChannelStatus()
  }

  const realTransport = createUniTransportAdapter({
    refreshAccessToken: resolveRefreshedAccessToken,
  })
  setTransportAdapter(createDemoTransportAdapter({ enabled: true, fallback: realTransport }))
  return readDataChannelStatus()
}

export { DEMO_SWITCH_ENV, isDemoEnabled, resolveDemoEnabled, readDemoEnv } from './switch'
export type { DemoEnvSnapshot } from './switch'
export { DEMO_BLOCKS, DEMO_ROUTE_META, DEMO_ROUTES, DEMO_TRACE_ID, matchDemoRoute } from './routes'
export type { DemoBlockId, DemoBlockMeta, DemoRouteMeta } from './routes'
export { DEMO_CONTRACT_SHAPES } from './contract'
export type { ContractShape } from './contract'
export { createDemoTransportAdapter } from './transport'
export type { DemoTransportOptions } from './transport'
