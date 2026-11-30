/**
 * P-05 红黑榜请求层单测(任务 2.5;G36-T2:补请求层键集合断言)。
 *
 * `params.spec.ts` 只覆盖纯函数的参数归一,「只使用契约内参数」若只由参数归一推出来,
 * 就是两段拼接的结论。本文件让 `fetchRedBlackPage` 走**真实请求链路**
 * (统一请求出口 → 假 `uni.request`),抓最终下发的 URL,断言:
 * - path 就是字面量 `/cred/redblack`(契约 `services/cred/docs/openapi.yaml:550`);
 * - query 键集合 ⊆ {page, pageSize, type, listType, category}(契约五参数,
 *   出处 `:550-594`),且不含任何契约外键(口径 P-14:没有时间窗 / 位置参数)。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureSessionHooks, installMiniProgramTransport, setRequestLogger } from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import { fetchRedBlackPage } from './data'
import { normalizeRankingsQuery } from './params'

/** 契约 `GET /cred/redblack` 的字面量 path(不从 `./data` / `./params` 取常量,避免自证) */
const RED_BLACK_PATH = '/cred/redblack'

/** 契约五参数的字面量 allowlist(出处 services/cred/docs/openapi.yaml:550-594) */
const CONTRACT_QUERY_KEYS = ['page', 'pageSize', 'type', 'listType', 'category'] as const

/** 契约 `RedBlackPage`(PageResult + `list`,services/cred/docs/openapi.yaml:1159-1167) */
const RED_BLACK_PAGE = {
  list: [],
  total: 0,
  page: 1,
  pageSize: 20,
}

const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data },
})

/** 抓一次真实请求的 path 与 query 键(顺序按 URL 出现顺序) */
const readRequest = (url: string): { path: string; keys: string[] } => {
  const [path = '', search = ''] = url.split('?')
  return { path, keys: [...new URLSearchParams(search).keys()] }
}

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

describe('P-05 请求层:GET /cred/redblack 只用契约参数(G36-T2)', () => {
  it('默认筛选:path 为字面量 /cred/redblack,query 键 ⊆ 契约五参数', async () => {
    const fake = installFakeUni(() => successEnvelope(RED_BLACK_PAGE))

    await fetchRedBlackPage(normalizeRankingsQuery())

    expect(fake.calls).toHaveLength(1)
    const request = readRequest(fake.calls[0]?.url ?? '')
    expect(request.path).toBe(RED_BLACK_PATH)
    expect(fake.calls[0]?.method).toBe('GET')
    expect(request.keys.length).toBeGreaterThan(0)
    for (const key of request.keys) {
      expect(CONTRACT_QUERY_KEYS).toContain(key)
    }
    // 契约外键一个都不出现(口径 P-14)
    expect(request.keys).not.toContain('week')
    expect(request.keys).not.toContain('nearby')
    expect(request.keys).not.toContain('keyword')
  })

  it('带品类筛选:键集合仍 ⊆ 契约五参数,不因多一个筛选入口而溢出', async () => {
    const fake = installFakeUni(() => successEnvelope(RED_BLACK_PAGE))

    await fetchRedBlackPage(
      normalizeRankingsQuery({ type: 'PERSON', listType: 'BLACK', category: ' 生鲜 ' }),
    )

    expect(fake.calls).toHaveLength(1)
    const request = readRequest(fake.calls[0]?.url ?? '')
    expect(request.path).toBe(RED_BLACK_PATH)
    expect(request.keys).toContain('category')
    expect(new Set(request.keys).size).toBe(request.keys.length)
    for (const key of request.keys) {
      expect(CONTRACT_QUERY_KEYS).toContain(key)
    }
  })

  it('非法筛选值回退后照常发一次请求,query 键依旧是契约五参数(不把非法键透传出去)', async () => {
    const fake = installFakeUni(() => successEnvelope(RED_BLACK_PAGE))

    await fetchRedBlackPage(
      normalizeRankingsQuery({ type: 'ADMIN', listType: 'BLUE', pageSize: '1000' }),
    )

    expect(fake.calls).toHaveLength(1)
    const request = readRequest(fake.calls[0]?.url ?? '')
    expect(request.path).toBe(RED_BLACK_PATH)
    expect(request.keys.sort()).toEqual(['listType', 'page', 'pageSize', 'type'])
  })
})
