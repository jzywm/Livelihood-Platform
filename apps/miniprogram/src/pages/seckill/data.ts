/**
 * P-11 秒杀会场取数(任务 3.1;R8:取数逻辑在本文件,`.vue` 只装配)。
 *
 * 四个数据块各走一个契约既有 operation:
 * - 活动列表:`GET /prod/seckill/activities` → `SeckillActivityPage`
 *   (services/prod/docs/openapi.yaml:676-708);
 * - 活动详情:`GET /prod/seckill/activities/{actId}` → `SeckillActivityDetailResult`
 *   (同上 :710-742,倒计时基准 `serverTime` 在 :1669);
 * - 抢购第一步(扣活动库存 + 取凭证):`POST /prod/seckill/activities/{actId}/order` → `SeckillOrderResult`
 *   (同上 :743-800,凭证 `seckillVoucher` 在 :1719);
 * - 抢购第二步(建单):`POST /trade/orders` → `OrderSubmitResult`
 *   (services/trade/docs/openapi.yaml:40-109,请求体 `OrderCreateRequest` 在 :932,`seckillVoucher` 在 :951)。
 *
 * 唯一请求出口是 `src/request`(`@minsheng/api-client` 的端点函数内部走统一 `request()`),
 * 本页 MUST NOT 直接调用 `uni.request` / `wx.request`。类型取契约生成物,不手写同形 DTO,也不新增字段。
 *
 * 两步与幂等的分工(R14 / spec「两步抢购」「任一步失败不重复扣」):
 * - 第一步扣活动库存**已由契约声明可选 `Idempotency-Key`**(`services/prod/docs/openapi.yaml` 的
 *   `POST /prod/seckill/activities/{actId}/order`,口径 P-44 / 任务 1.5):携带时一次扣减只签发一次凭证,
 *   同键重放返回**同一凭证**(`seckillVoucher` / `orderId` / 余量与首次一致),不会二次扣减;
 *   键作用域为 `actId + accountId`。因此超时「结果未知」时页面可以拿同一把键安全重放(见 `use-seckill.ts`);
 * - 第二步 `POST /trade/orders` 同样是契约声明 `Idempotency-Key` 的写接口(幂等表 slug `trade.order`),
 *   键由调用方(意图层)给出并原样下发,重试复用同一把键;这里不生成兜底键。
 */

import { prod, trade } from '@minsheng/api-client'
import { encodeActId } from './params'

/** 活动列表的查询参数(取自生成物:分页 / 活动状态筛选) */
export type SeckillListQuery = NonNullable<Parameters<typeof prod.listSeckillActivities>[0]>

/** 契约 `SeckillActivityPage`(PageResult + `list`;services/prod/docs/openapi.yaml:1653-1663) */
export type SeckillActivityPage = Awaited<ReturnType<typeof prod.listSeckillActivities>>

/** 契约 `SeckillActivity`(services/prod/docs/openapi.yaml:1582-1652) */
export type SeckillActivity = NonNullable<SeckillActivityPage['list']>[number]

/** 契约 `SeckillActivityStatus`(同上 :1575-1580):预告 / 进行中 / 已结束 */
export type SeckillActivityStatus = SeckillActivity['status']

/** 契约 `SeckillActivityDetailResult`(同上 :1662-1681):活动 + 服务端时间 + 本账号已抢件数 */
export type SeckillActivityDetailResult = Awaited<ReturnType<typeof prod.getSeckillActivities>>

/** 契约 `SeckillOrderResult`(同上 :1701-1735):凭证 + 活动余量;`orderId` 可为 null */
export type SeckillOrderResult = Awaited<ReturnType<typeof prod.createSeckillActivitiesOrder>>

/** 契约 `OrderCreateRequest`(services/trade/docs/openapi.yaml:932-959) */
export type OrderCreateBody = Parameters<typeof trade.createOrders>[0]

/** 契约 `OrderSubmitResult`(同上 :960-969) */
export type OrderSubmitResult = Awaited<ReturnType<typeof trade.createOrders>>

/** 一次取活动列表;单测注入同签名替身即可断言最终下发的 query */
export type SeckillListFetcher = (query: SeckillListQuery) => Promise<SeckillActivityPage>

/** 一次取活动详情 */
export type SeckillDetailFetcher = (actId: string) => Promise<SeckillActivityDetailResult>

/** 第一步:扣活动库存并取得一次性凭证(契约声明可选幂等键,同键重放返回同一凭证) */
export type SeckillDeductFn = (
  actId: string,
  quantity: number,
  idempotencyKey: string,
) => Promise<SeckillOrderResult>

/** 第二步:以秒杀凭证建单(必须带幂等键) */
export type SeckillOrderFn = (
  body: OrderCreateBody,
  idempotencyKey: string,
) => Promise<OrderSubmitResult>

/** 活动列表:进行中在前、预告在后,分页(排序口径由后端保证,前端不重排) */
export const listSeckillActivities: SeckillListFetcher = (query) =>
  prod.listSeckillActivities(query)

/** 活动详情:倒计时基准 `serverTime`、已抢比例、每人限购、本账号已抢件数 */
export const getSeckillActivity: SeckillDetailFetcher = (actId) =>
  prod.getSeckillActivities(encodeActId(actId))

/** 抢购第一步:只扣活动库存(D22 独立账本),返回一次性凭证与余量;键由意图层给出 */
export const deductSeckillStock: SeckillDeductFn = (actId, quantity, idempotencyKey) =>
  prod.createSeckillActivitiesOrder(encodeActId(actId), { quantity }, idempotencyKey)

/** 抢购第二步:带 `seckillVoucher` 建单;键由意图层给出,重试复用同一把 */
export const createSeckillOrder: SeckillOrderFn = (body, idempotencyKey) =>
  trade.createOrders(body, { idempotencyKey })
