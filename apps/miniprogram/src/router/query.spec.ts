/**
 * query 归一单测(任务 1.5;spec「参数名与契约一致」)。
 *
 * 关键断言:红黑榜页解析出的 `type` / `listType` 可直接作为 `GET /cred/redblack` 的查询参数,
 * 页面内不需要二次改名;非法值按 docs/01 §三 回退默认,不报错。
 * 契约参数名直接对着 `services/cred/docs/openapi.yaml` 的 `/cred/redblack` 段落核对。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_MAX,
  parseMerchantDetailQuery,
  parseRedBlackQuery,
} from './query'

/** 定位仓库根:从当前工作目录向上找 `pnpm-workspace.yaml`(单包运行与根目录运行都适用) */
const findRepoRoot = (): string => {
  let dir = process.cwd()
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir
    dir = dirname(dir)
  }
  throw new Error('未找到仓库根(pnpm-workspace.yaml),无法核对契约文件')
}

const readContract = (relativePath: string): string =>
  readFileSync(join(findRepoRoot(), relativePath), 'utf8')

/** 契约文件(仓库根 services/cred/docs/openapi.yaml)里 `/cred/redblack` 的路径段 */
const credOpenapi = readContract('services/cred/docs/openapi.yaml')
const redBlackBlock = credOpenapi.slice(
  credOpenapi.indexOf('  /cred/redblack:'),
  credOpenapi.indexOf('\ncomponents:'),
)

/** 分页参数的契约定义(services/_common/openapi.yaml 的 Page / PageSize) */
const commonOpenapi = readContract('services/_common/openapi.yaml')
const pageParamBlock = commonOpenapi.slice(
  commonOpenapi.indexOf('    Page:'),
  commonOpenapi.indexOf('    IdempotencyKey:'),
)

describe('红黑榜 query 与 GET /cred/redblack 契约一致', () => {
  it('type / listType 解析后可直接用于 GET /cred/redblack(无需二次改名)', () => {
    const params = parseRedBlackQuery({
      type: 'PERSON',
      listType: 'BLACK',
      page: '2',
      pageSize: '50',
    })

    expect(params).toEqual({ type: 'PERSON', listType: 'BLACK', page: 2, pageSize: 50 })
    // 键名就是契约里的查询参数名,顺序即请求串顺序
    expect(Object.keys(params)).toEqual(['type', 'listType', 'page', 'pageSize'])

    // 直接把解析结果交给请求层即可:序列化出来的参数名与契约逐字一致
    const query = new URLSearchParams(
      Object.entries(params).map(([key, value]) => [key, String(value)]),
    ).toString()
    expect(query).toBe('type=PERSON&listType=BLACK&page=2&pageSize=50')
  })

  it('契约文件里 /cred/redblack 的参数名与解析结果同名', () => {
    expect(redBlackBlock).toMatch(/name: type\b/)
    expect(redBlackBlock).toMatch(/name: listType\b/)
    expect(redBlackBlock).toMatch(/enum: \[RED, BLACK\]/)
    expect(redBlackBlock).toContain('#/components/schemas/ScoreSubjectType')
    // page / pageSize 在契约里是公共参数引用,名字与缺省值由 _common 定义
    expect(redBlackBlock).toContain('components/parameters/Page')
    expect(redBlackBlock).toContain('components/parameters/PageSize')
    expect(pageParamBlock).toMatch(/name: page\b/)
    expect(pageParamBlock).toMatch(/name: pageSize\b/)
    expect(pageParamBlock).toMatch(/maximum: 100/)
    expect(pageParamBlock).toMatch(/default: 20/)
    expect(pageParamBlock).toMatch(/default: 1/)
  })

  it('缺省值取 docs/02 §六 口径:page=1、pageSize=20、MERCHANT / RED', () => {
    expect(parseRedBlackQuery({})).toEqual({
      type: 'MERCHANT',
      listType: 'RED',
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    })
  })

  it('非法 type / listType 回退默认且不报错', () => {
    expect(parseRedBlackQuery({ type: 'UNKNOWN', listType: 'GREEN' })).toEqual({
      type: 'MERCHANT',
      listType: 'RED',
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    })
    expect(parseRedBlackQuery({ type: 'SUPPLIER', listType: 'BLACK' })).toMatchObject({
      type: 'SUPPLIER',
      listType: 'BLACK',
    })
  })

  it('页大小上限 100、页码从 1 起,非法数字回退缺省', () => {
    expect(parseRedBlackQuery({ pageSize: '500' }).pageSize).toBe(PAGE_SIZE_MAX)
    expect(parseRedBlackQuery({ pageSize: '0' }).pageSize).toBe(DEFAULT_PAGE_SIZE)
    expect(parseRedBlackQuery({ pageSize: 'abc' }).pageSize).toBe(DEFAULT_PAGE_SIZE)
    expect(parseRedBlackQuery({ page: '0' }).page).toBe(1)
    expect(parseRedBlackQuery({ page: '-3' }).page).toBe(1)
    expect(parseRedBlackQuery({ page: '7' }).page).toBe(7)
  })
})

describe('一店一档 query 用契约路径参数名 merchantId', () => {
  it('merchantId 原样取用', () => {
    expect(parseMerchantDetailQuery({ merchantId: 'mer_1001' })).toEqual({
      merchantId: 'mer_1001',
    })
  })

  it('缺 merchantId 返回 null(页面呈现缺参态),且不认非契约参数名', () => {
    expect(parseMerchantDetailQuery({})).toBeNull()
    expect(parseMerchantDetailQuery({ merchantId: '   ' })).toBeNull()
    expect(parseMerchantDetailQuery({ id: 'mer_1001' })).toBeNull()
  })
})
