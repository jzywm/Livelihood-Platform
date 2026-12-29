/**
 * 档案与价目表开发态 handler 的异常输入用例(openspec 变更 add-manage-backoffice-pages ·
 * 任务 2.1;spec「档案与价目表维护」)。
 *
 * 为什么需要:`manage-profile.ts` 是写端点 handler,`items` 来自请求体,形状不可信;
 * `items: [null]` 这类 payload 若直接读 `item.name`,handler 会抛 TypeError,MSW 只能吞成
 * 500/未处理错误。本文件用 `msw/node` 发真实请求,证明非法条目走「参数错误」而不是崩溃,
 * 并顺带锁住正常路径(合法 items 仍返回 `version + 1`)。
 *
 * 与 `apps/pc/src/mocks/handlers/handlers.test.ts` 同一手法:handler 的职责就是拦截原始 HTTP,
 * 因此本文件必须用原始 `fetch` 驱动;豁免只作用于本文件,不放宽页面层的唯一请求通道。
 */
/* eslint-disable no-restricted-globals -- mocks handler 的运行时用例,必须用原始传输驱动 handler */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { apiBaseUrl } from '../../../mocks/env'
import { manageProfileHandlers } from '../../../mocks/handlers/manage-profile'

/** 与 handlers.test.ts 同口径:配了 base 用绝对地址,否则用本地 origin 匹配 `*` 模式 */
const ORIGIN = apiBaseUrl === '' ? 'http://localhost:5173' : apiBaseUrl

const server = setupServer(...manageProfileHandlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterAll(() => {
  server.close()
})

/** 契约 Envelope 的最小形状(本文件只断言 code / message / data.version) */
interface MockEnvelope {
  readonly code: number
  readonly message: string
  readonly data: unknown
}

/** 发一次 PUT:幂等键固定值,避免因缺键先被 1001 拦下而测不到条目校验 */
async function putPriceList(path: string, payload: unknown): Promise<MockEnvelope> {
  const response = await fetch(`${ORIGIN}${path}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'cred.price:test',
    },
    body: JSON.stringify(payload),
  })
  return (await response.json()) as MockEnvelope
}

describe('manage-profile handler:价目表异常 payload', () => {
  it('items 含 null 时返回参数错误,handler 不抛 TypeError', async () => {
    const body = await putPriceList('/cred/merchants/m_1/price', {
      version: 1,
      items: [null],
    })

    expect(body.code).toBe(1001)
    expect(body.message).toContain('条目必须是对象')
  })

  it('items 含非对象基本类型时同样按参数错误拒绝', async () => {
    const body = await putPriceList('/cred/merchants/m_1/price', {
      version: 1,
      items: ['不是对象'],
    })

    expect(body.code).toBe(1001)
    expect(body.message).toContain('条目必须是对象')
  })

  it('合法 items 仍正常返回 version+1(拒绝分支没有吞掉正常路径)', async () => {
    const body = await putPriceList('/cred/merchants/m_1/price', {
      version: 4,
      items: [{ name: '有机肥', price: '88' }],
    })

    expect(body.code).toBe(0)
    expect((body.data as { version: number }).version).toBe(5)
  })
})
