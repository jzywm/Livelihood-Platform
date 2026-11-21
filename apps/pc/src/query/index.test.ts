/**
 * 查询层唯一出口(openspec/changes/add-frontend-api-layer tasks 4.1–4.3、design.md D5)。
 *
 * 页面只从 `apps/pc/src/query` 取查询键与钩子;本用例固定这组公开导出名,
 * 避免后续把某个钩子改名 / 挪走时页面悄悄断链。
 */
import { describe, expect, it } from 'vitest'
import * as query from './index'

describe('query 层唯一出口', () => {
  it('暴露查询键、查询钩子、写钩子与分页助手', () => {
    expect(typeof query.createQueryClient).toBe('function')
    expect(typeof query.toRequestState).toBe('function')
    expect(typeof query.useRequestState).toBe('function')
    expect(typeof query.endpointQueryKey).toBe('function')
    expect(typeof query.withQueryParams).toBe('function')
    expect(typeof query.useApiQuery).toBe('function')
    expect(typeof query.useApiMutation).toBe('function')
    expect(typeof query.useApiPagedQuery).toBe('function')
    expect(typeof query.useApiInfiniteQuery).toBe('function')
    expect(typeof query.pageQueryKey).toBe('function')
    expect(query.DEFAULT_PAGE_SIZE).toBe(20)
    expect(query.queryKeys.acc.listWalletFlows).toEqual(['acc', 'listWalletFlows'])
  })
})