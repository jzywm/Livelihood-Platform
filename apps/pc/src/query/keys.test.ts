/**
 * 查询键常量集合单测(openspec/changes/add-frontend-api-layer tasks 4.1)。
 *
 * 覆盖口径:
 * - 覆盖全部可查询端点(14 个服务 96 个 GET operation),不多不少;
 * - 每个键根 = `[服务名, 端点函数名]`,全局唯一、可稳定比较;
 * - 不同服务的同名端点互不串键(`acc.listMe` ≠ `profile.listMe`);
 * - 参数并进键时字段排序、丢弃 undefined,同义参数得到同一个键,且不改动键根。
 */
import { describe, expect, it } from 'vitest'
import { endpointQueryKey, queryKeys, withQueryParams } from './keys'

/** 可查询端点总数:契约里 14 个服务共 96 个 GET operation(新增端点时须同步登记键) */
const EXPECTED_QUERY_ENDPOINTS = 96

interface FlatKey {
  readonly service: string
  readonly endpoint: string
  readonly key: readonly [string, string]
}

const flattenKeys = (): readonly FlatKey[] =>
  Object.entries(queryKeys).flatMap(([service, keys]) =>
    Object.entries(keys as Record<string, readonly [string, string]>).map(([endpoint, key]) => ({
      service,
      endpoint,
      key,
    })),
  )

describe('queryKeys · 端点与查询键一一对应(任务 4.1)', () => {
  it('覆盖全部 96 个可查询端点', () => {
    expect(flattenKeys()).toHaveLength(EXPECTED_QUERY_ENDPOINTS)
  })

  /**
   * 经营端六页补登记的三个端点键（openspec 变更 add-manage-backoffice-pages 任务 7.1）：
   * 秒杀列表 / 详情（PRD-6/7）与订单状态时间轴（TRD-9）。逐条锁定「服务 + 端点函数名」，
   * 防止把键名写对却把服务域挂错（如 trade.getOrdersEvents 误挂 prod）。
   */
  it('经营端任务 7.1 补登记的三个端点键齐备且落在正确服务域', () => {
    expect(queryKeys.prod.listSeckillActivities).toEqual(['prod', 'listSeckillActivities'])
    expect(queryKeys.prod.getSeckillActivities).toEqual(['prod', 'getSeckillActivities'])
    expect(queryKeys.trade.getOrdersEvents).toEqual(['trade', 'getOrdersEvents'])
  })

  /**
   * 任务 5.1 补登记的商品规格端点键（PRD-4，不分页）：
   * 详情抽屉的规格与库存只经 `getItemsSkus` 读取，键必须落在 prod 服务域。
   */
  it('任务 5.1 补登记的商品规格端点键落在 prod 服务域', () => {
    expect(queryKeys.prod.getItemsSkus).toEqual(['prod', 'getItemsSkus'])
    // 与详情端点分属不同键，规格与库存各自缓存、互不覆盖
    expect(queryKeys.prod.getItemsSkus).not.toEqual(queryKeys.prod.getItems)
  })

  it('每个键根都是 [服务名, 端点函数名] 且全局唯一', () => {
    const keys = flattenKeys()
    const serialized = keys.map(({ key }) => JSON.stringify(key))
    expect(new Set(serialized).size).toBe(keys.length)

    for (const { service, endpoint, key } of keys) {
      expect(key).toEqual([service, endpoint])
    }
  })

  it('不同服务的同名端点各自成键,不串缓存', () => {
    expect(queryKeys.acc.listMe).not.toEqual(queryKeys.profile.listMe)
    expect(queryKeys.acc.listMe).toEqual(['acc', 'listMe'])
    expect(queryKeys.profile.listMe).toEqual(['profile', 'listMe'])
    // 同一服务内也不允许把相邻端点的键当近似值:前缀匹配按数组元素全等比较
    expect(queryKeys.acc.listWalletFlows).not.toEqual(queryKeys.acc.listWalletSummary)
  })

  it('endpointQueryKey 生成可比较的键根', () => {
    expect(endpointQueryKey('trace', 'getScan')).toEqual(['trace', 'getScan'])
  })
})

describe('withQueryParams · 参数并进键(任务 4.1 / 4.3)', () => {
  it('不给参数时返回键根本身', () => {
    expect(withQueryParams(queryKeys.acc.listWalletFlows)).toEqual(['acc', 'listWalletFlows'])
  })

  it('参数按字段名排序并丢弃 undefined,同义参数得到同一个键', () => {
    const left = withQueryParams(queryKeys.acc.listWalletFlows, { page: 2, pageSize: 20 })
    const right = withQueryParams(queryKeys.acc.listWalletFlows, { pageSize: 20, page: 2 })
    const withHole = withQueryParams(queryKeys.acc.listWalletFlows, {
      page: 2,
      pageSize: 20,
      type: undefined,
    })

    expect(left).toEqual(right)
    expect(withHole).toEqual(left)
    // 键根不被就地修改(页面共享同一个常量)
    expect(queryKeys.acc.listWalletFlows).toEqual(['acc', 'listWalletFlows'])
  })
})