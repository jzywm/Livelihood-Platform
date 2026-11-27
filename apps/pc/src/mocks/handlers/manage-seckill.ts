/**
 * 经营端「秒杀活动配置」开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 6.1 / 6.2;design.md D2「开发态分支由 MSW 承接」)。
 *
 * 只承接页面真正使用的两个只读端点(契约里也确实只有这两个可读端点):
 * - `GET /prod/seckill/activities`(PRD-6 列表,支持 `status` 筛选,缺省返回进行中 + 预告);
 * - `GET /prod/seckill/activities/{actId}`(PRD-7 详情)。
 *
 * **不新增写 handler**:PROD 契约没有 admin 新建 / 编辑 / 改库存端点,页面也不会发写请求
 * (写开关 `PROD_WRITE_ENABLED = false`,见 `features/manage/seckill/data.ts`)。按「mock 按契约
 * 形状」的纪律,这里不臆造 `POST /prod/seckill/activities` 之类的假端点。
 *
 * 注册说明:本文件只导出 handler 数组;`apps/pc/src/mocks/handlers/index.ts` 不在本组写域,
 * 汇总注册由该文件的所有者完成(已记入交付 NEEDS)。
 */
import { http } from 'msw'
import type { prod } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = prod.ContractPaths
type SeckillActivityPage = MockData<Paths, '/prod/seckill/activities', 'get'>
type SeckillActivityDetail = MockData<Paths, '/prod/seckill/activities/{actId}', 'get'>
type SeckillActivity = NonNullable<SeckillActivityPage['list']>[number]

/**
 * 三条活动覆盖契约三种状态,商品部分复用 `MarketItem` 形状(与选品广场同构):
 * 进行中 / 预告 / 已结束各一条,时间区间互不重叠,便于页面演示状态展示与冲突校验基线。
 */
const activities: SeckillActivity[] = [
  {
    actId: 'act_20261111001',
    item: {
      itemId: 'item_20260115001',
      name: '有机复合肥',
      category: '农资',
      price: '168.50',
      unit: '袋',
      supplierName: '张*农资',
      creditScore: 92,
      traceComplete: true,
      imageKeys: ['item/2026/01/10/001.jpg'],
    },
    seckillPrice: '99.00',
    totalStock: 100,
    remainingStock: 37,
    soldRatio: 0.63,
    purchaseLimit: 2,
    status: 'ONGOING',
    startAt: '2026-11-11T00:00:00Z',
    endAt: '2026-11-11T02:00:00Z',
  },
  {
    actId: 'act_20261112001',
    item: {
      itemId: 'item_20260115002',
      name: '当季脐橙（礼盒）',
      category: '生鲜',
      price: '88.00',
      unit: '箱',
      supplierName: '王*果园',
      creditScore: 88,
      traceComplete: true,
      imageKeys: ['item/2026/01/15/002.jpg'],
    },
    seckillPrice: '59.00',
    totalStock: 60,
    remainingStock: 60,
    soldRatio: 0,
    purchaseLimit: 1,
    status: 'UPCOMING',
    startAt: '2026-11-12T00:00:00Z',
    endAt: '2026-11-12T02:00:00Z',
  },
  {
    actId: 'act_20261110001',
    item: {
      itemId: 'item_20260115003',
      name: '山地散养土鸡蛋',
      category: '生鲜',
      price: '45.00',
      unit: '盒',
      supplierName: '王*果园',
      creditScore: 88,
      traceComplete: false,
      imageKeys: ['item/2026/01/15/003.jpg'],
    },
    seckillPrice: '29.90',
    totalStock: 80,
    remainingStock: 0,
    soldRatio: 1,
    purchaseLimit: 3,
    status: 'ENDED',
    startAt: '2026-11-10T00:00:00Z',
    endAt: '2026-11-10T02:00:00Z',
  },
]

/** 服务端时间:详情倒计时基准(经营端当前只消费 activity 字段,仍按契约给全) */
const SERVER_TIME = '2026-11-11T00:30:00Z'

export const manageSeckillHandlers = [
  http.get(apiPattern('/prod/seckill/activities'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const status = new URL(request.url).searchParams.get('status')
    // 契约:缺省返回进行中 + 预告,`ENDED` 需显式指定
    const visible =
      status === null || status.trim() === ''
        ? activities.filter((activity) => activity.status !== 'ENDED')
        : activities.filter((activity) => activity.status === status)

    const page: SeckillActivityPage = paginate(visible, request)
    return ok(page)
  }),

  http.get(apiPattern('/prod/seckill/activities/:actId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const { actId } = params
    const activity = activities.find((candidate) => candidate.actId === actId)
    if (activity === undefined) return fail(3006, `秒杀活动不存在：${String(actId)}`)

    const detail: SeckillActivityDetail = {
      activity,
      serverTime: SERVER_TIME,
      myPurchasedQuantity: 0,
    }
    return ok(detail)
  }),
]