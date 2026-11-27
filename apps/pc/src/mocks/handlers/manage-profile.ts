/**
 * M-03 档案与价目表维护的开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 2.1;spec「档案与价目表维护」)。
 *
 * 只承接本页的两个**写**端点:
 * - `PUT /cred/merchants/{merchantId}`(A-03 档案维护)→ 返回 `merchantId + updatedAt`;
 * - `PUT /cred/merchants/{merchantId}/price`(A-04 价目表维护)→ 返回新的 `version` 与 `items`。
 *
 * 读端点不在本文件重复:`GET /cred/merchants/{merchantId}` 与
 * `GET /cred/merchants/{merchantId}/price` 已由既有的 `handlers/cred.ts` 按契约承接。
 *
 * 注册状态(交付 NEEDS):`apps/pc/src/mocks/handlers/index.ts` 不在本组写域,故本文件只导出
 * handler 数组、尚未并入联调通道;任务 7.1 收口时把 `manageProfileHandlers` 插到
 * `credHandlers` 之后、`fallbackHandlers` 之前即可(顺序纪律见 index.ts 文件头)。
 *
 * 两条与页面验收直接相关的行为:
 * 1. **缺幂等键直接拒绝**:写操作 MUST 带 `Idempotency-Key`(任务 2.1 的验收点),
 *    开发态缺键返回 1001,避免页面「忘了传键」却看起来成功;
 * 2. **价格版本单调 +1**:A-04 的 `version` 是乐观锁,handler 以 `body.version + 1` 模拟
 *    服务端留痕,页面成功提示里的版本号因此可被核对。
 */
import { http } from 'msw'
import type { cred } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = cred.ContractPaths

/** A-03 请求体 / 响应体(类型取契约生成物,不手写同形 DTO) */
type MerchantUpdateBody = MockBody<Paths, '/cred/merchants/{merchantId}', 'put'>
type MerchantUpdateResult = MockData<Paths, '/cred/merchants/{merchantId}', 'put'>

/** A-04 请求体 / 响应体 */
type PriceUpdateBody = MockBody<Paths, '/cred/merchants/{merchantId}/price', 'put'>
type PriceUpdateResult = MockData<Paths, '/cred/merchants/{merchantId}/price', 'put'>

/** 幂等键请求头(契约名与传输层一致) */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'

/** 写操作缺键判据:空白键等同缺键,与传输层的 `trim() !== ''` 同口径 */
const hasIdempotencyKey = (request: Request): boolean => {
  const key = request.headers.get(IDEMPOTENCY_KEY_HEADER)
  return key !== null && key.trim() !== ''
}

/** 版本号必须是正整数(契约 `int32`);非法值按参数错误返回,不静默 +1 */
const isValidVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0

/** 条目运行时形状:先判对象再读字段,null / 基本类型一律按参数错误拒绝 */
const isPriceItemObject = (item: unknown): item is { name?: unknown } =>
  typeof item === 'object' && item !== null

export const manageProfileHandlers = [
  /**
   * A-03 档案维护:至少提交一个更新项(与契约描述一致)。
   * 成功时回显商户号与当前时间,页面据此展示「档案已保存(更新时间)」。
   */
  http.put(apiPattern('/cred/merchants/:merchantId'), async ({ request, params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    if (!hasIdempotencyKey(request)) {
      return fail(1001, '缺少 Idempotency-Key：档案维护必须经意图层提交')
    }

    const body = (await request.json()) as MerchantUpdateBody | null
    if (body === null || typeof body !== 'object' || Object.keys(body).length === 0) {
      return fail(1001, '档案维护至少提交一个更新项')
    }

    const result: MerchantUpdateResult = {
      merchantId: String(params.merchantId),
      updatedAt: new Date().toISOString(),
    }
    return ok(result)
  }),

  /**
   * A-04 价目表维护:请求体必须是完整 `items` + 乐观锁 `version`。
   * 服务端以 `version + 1` 留痕;条目名称必填(契约 `required`),空名称按参数错误拒绝。
   */
  http.put(apiPattern('/cred/merchants/:merchantId/price'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    if (!hasIdempotencyKey(request)) {
      return fail(1001, '缺少 Idempotency-Key：价目表维护必须经意图层提交')
    }

    const body = (await request.json()) as PriceUpdateBody | null
    if (body === null || typeof body !== 'object' || !Array.isArray(body.items)) {
      return fail(1001, '价目表条目必须是数组')
    }
    if (!isValidVersion(body.version)) {
      return fail(1001, '价目表版本号非法')
    }

    // 先判对象再读字段:items 里的 null / 基本类型不能让 handler 抛 TypeError
    const rawItems: unknown[] = body.items
    if (!rawItems.every(isPriceItemObject)) {
      return fail(1001, '价目条目必须是对象')
    }
    if (
      rawItems.some((item) => {
        const name = (item as { name?: unknown }).name
        return typeof name !== 'string' || name.trim() === ''
      })
    ) {
      return fail(1001, '价目条目名称不能为空')
    }

    const result: PriceUpdateResult = {
      items: body.items,
      version: body.version + 1,
      updatedAt: new Date().toISOString(),
    }
    return ok(result)
  }),
]

export default manageProfileHandlers