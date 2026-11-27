/**
 * 经营端「秒杀活动配置」数据注入模块(openspec 变更 add-manage-backoffice-pages · 任务 1.2;
 * design.md D2 / D4,spec Requirement「秒杀活动配置」)。
 *
 * 本模块只包契约里**已有**的 PROD 秒杀端点(add-prod-trade-contract-gap 落地):
 * - 列表:`prod.listSeckillActivities`(PRD-6,分页 + 状态筛选);
 * - 详情:`prod.getSeckillActivities`(PRD-7,含倒计时基准 `serverTime`);
 * - 下单:`prod.createSeckillActivitiesOrder`(PRD-8)属**买家会场**写操作,经营端配置页不使用,
 *   故本模块不导出它——经营端不该借道买家接口改活动。
 *
 * 契约缺口(本组写域之外,记入交付 NEEDS,直接影响任务 6.2):
 * `services/prod/docs/openapi.yaml` 只有上述 3 个秒杀 operation
 * (prod.d.ts:719 / :773 / :822),**没有新建 / 编辑 / 删除活动或改库存的 admin 端点**。
 * 因此「新建与编辑库存、限购与时间区间」「时间重叠冲突校验」当前无契约可依;
 * design.md D4 的裁决是「契约落地后再开放新建 / 编辑」,本模块不按自造字段先做。
 * 已按契约可判定的一条规则在此给出:`ONGOING` / `ENDED` 的活动库存不可编辑(见
 * `isSeckillStockEditable`),页面据此禁用字段并说明原因。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:`useXxx(params)` → `UseApiPagedQueryResult<T>`(列表)/ `UseApiQueryResult<T>`(单资源);
 * - 写:`xxx...(..., intentKey: string)`;本模块当前没有可用的经营端写端点,故不导出写函数。
 */
import { useEffect, useMemo } from 'react'
import { prod as prodApi } from '@minsheng/api-client'
import type { prod } from '@minsheng/api-client/src/generated'
import {
  queryKeys,
  useApiPagedQuery,
  useApiQuery,
  withQueryParams,
} from '../../../query'
import type {
  QueryKeyParams,
  UseApiPagedQueryResult,
  UseApiQueryResult,
} from '../../../query'

/** 秒杀活动条目(PRD-6 列表 / PRD-7 详情同构;商品部分复用 `MarketItem`) */
export type SeckillActivity = prod.components['schemas']['SeckillActivity']

/** 秒杀活动分页结构(`SeckillActivityPage` = `PageResult` + `list`) */
export type SeckillActivityPage = prod.components['schemas']['SeckillActivityPage']

/** 秒杀活动详情聚合(活动 + 服务端时间 + 本账号已抢件数) */
export type SeckillActivityDetail = prod.components['schemas']['SeckillActivityDetailResult']

/** 活动状态(预告 / 进行中 / 已结束) */
export type SeckillActivityStatus = prod.components['schemas']['SeckillActivityStatus']

/** 列表每页条数(页面给值;契约上限 100 由查询层收敛) */
export const SECKILL_PAGE_SIZE = 10

/**
 * 冲突校验基线的契约真实语义(design.md D4 / D7,交付 GAP-1 / GAP-2):
 *
 * - PRD-6 列表**不传 `status` 时只返回「进行中 + 预告」**,`ENDED` 必须显式查询
 *   (`prod.d.ts` 的 `/prod/seckill/activities` query 注释)。只取默认页会让
 *   「与已结束活动重叠」漏判,所以基线固定跑两轮:默认查询 + `status:'ENDED'` 查询,按 `actId` 去重合并;
 * - 契约没有按商户过滤的参数,基线只能是「当前可读的全部活动」;为不漏第 101 条,
 *   按 `PageResult.total` 继续翻页直到取完,而不是只取第一页 100 条;
 * - 翻页设明确上限 `SECKILL_BASELINE_MAX_PAGES`,契约异常(总数虚高 / 数据抖动)时不无限翻页,
 *   超出上限时返回 `truncated=true`,页面如实提示基线不完整。
 */
export const SECKILL_BASELINE_PAGE_SIZE = 100

/** 基线翻页上限:50 页 × 100 = 5000 条活动;超出即标记基线不完整,不再继续请求 */
export const SECKILL_BASELINE_MAX_PAGES = 50

/** 冲突基线:合并后的全部既有活动 + 是否因上限被截断 */
export interface SeckillConflictBaseline {
  readonly activities: readonly SeckillActivity[]
  readonly truncated: boolean
}

/** 基线取数函数入参(与 PRD-6 query 同形,只在这里用到可注入形态) */
export interface SeckillBaselineQuery {
  readonly page: number
  readonly pageSize: number
  readonly status?: SeckillActivityStatus
}

/** 基线分页取数函数:生产路径是端点函数,单测可注入替身,不必 mock 整个 api-client */
export type SeckillBaselineFetcher = (
  query: SeckillBaselineQuery,
) => Promise<SeckillActivityPage>

/**
 * 取冲突基线:默认查询(进行中 + 预告)+ ENDED 查询,逐页取全量后按 `actId` 去重。
 * 纯异步函数,不依赖 React;`useSeckillConflictBaseline` 只负责把它接进查询层。
 */
export async function fetchSeckillConflictBaseline(
  fetchPage: SeckillBaselineFetcher = prodApi.listSeckillActivities,
): Promise<SeckillConflictBaseline> {
  const byActId = new Map<string, SeckillActivity>()
  let truncated = false

  // 两轮:undefined = 契约缺省(进行中 + 预告);ENDED 必须显式指定
  for (const status of [undefined, 'ENDED'] as const) {
    let page = 1
    while (true) {
      const payload = await fetchPage({
        page,
        pageSize: SECKILL_BASELINE_PAGE_SIZE,
        ...(status === undefined ? {} : { status }),
      })
      for (const activity of payload.list ?? []) byActId.set(activity.actId, activity)

      const total = payload.total ?? 0
      // 已取条数 >= 服务端总数:这一轮取完
      if (page * SECKILL_BASELINE_PAGE_SIZE >= total) break
      if (page >= SECKILL_BASELINE_MAX_PAGES) {
        truncated = true
        break
      }
      page += 1
    }
  }

  return { activities: [...byActId.values()], truncated }
}

/**
 * 冲突基线查询:一次取全量(受上限保护)。
 * 与列表查询共用端点键根,靠参数 `scope` 区分缓存,不与列表分页缓存互相污染。
 */
export function useSeckillConflictBaseline(): UseApiQueryResult<SeckillConflictBaseline> {
  return useApiQuery<SeckillConflictBaseline>({
    queryKey: withQueryParams(seckillListKeyRoot, { scope: 'conflictBaseline' }),
    query: fetchSeckillConflictBaseline,
  })
}

/**
 * PROD 骨架未实现期间的真实写请求开关(design.md D4 / D7 父 agent 裁决)。
 *
 * `false` 时点击提交只说明「服务端尚未实现,本次提交不会生效」,**不发任何写请求**;
 * 时间重叠等校验先于本开关执行,保证「时间重叠被拒绝」场景独立可测。
 * 开关只影响真实写请求,不影响校验与提示。
 */
export const PROD_WRITE_ENABLED: boolean = false

/** 开关为 false 时提交后展示的说明(父 agent 裁决原文,测试据此断言) */
export const PROD_WRITE_DISABLED_NOTICE = '服务端尚未实现，本次提交不会生效'

/**
 * 秒杀列表 / 详情的查询键根。
 *
 * 两个键已由任务 7.1 登记进 `query/keys.ts`（`prod.listSeckillActivities` /
 * `prod.getSeckillActivities`，键根 = `['prod', '<端点函数名>']`），本文件直接引用
 * 常量即可，不再用 `endpointQueryKey` 现场派生「等价的键」。
 */
const seckillListKeyRoot = queryKeys.prod.listSeckillActivities
const seckillDetailKeyRoot = queryKeys.prod.getSeckillActivities

/** 秒杀列表取数入参:字段与 PRD-6 query 参数一一对应 */
export interface SeckillListParams {
  /** 活动状态筛选(缺省返回进行中 + 预告;`ENDED` 需显式指定) */
  readonly status?: SeckillActivityStatus
  /** 页码(从 1 开始,受控值) */
  readonly page: number
  /** 每页条数(页面给,上限 100) */
  readonly pageSize: number
}

/** 空页判定:本页没有活动是「空」态 */
const isEmptyActivityPage = (payload: SeckillActivityPage): boolean =>
  (payload.list?.length ?? 0) === 0

/**
 * 秒杀活动列表查询。
 * 筛选指纹只含 `status`;地址栏页码与查询层内部页码对齐(翻页 / 刷新只有一份真相)。
 */
export function useSeckillActivities(
  params: SeckillListParams,
): UseApiPagedQueryResult<SeckillActivityPage> {
  const { status, page, pageSize } = params

  const filters = useMemo<QueryKeyParams>(() => ({ status }), [status])

  const result = useApiPagedQuery<SeckillActivityPage>({
    queryKey: seckillListKeyRoot,
    query: ({ page: requestPage, pageSize: requestPageSize }) =>
      prodApi.listSeckillActivities({ page: requestPage, pageSize: requestPageSize, status }),
    params: filters,
    pageSize,
    initialPage: page,
    isEmpty: isEmptyActivityPage,
  })

  const { page: currentPage, setPage } = result

  useEffect(() => {
    if (currentPage !== page) setPage(page)
  }, [currentPage, page, setPage])

  return result
}

/** 秒杀活动详情查询(倒计时基准 `serverTime` 由页面消费);`actId` 为空时不发请求 */
export function useSeckillActivity(actId: string): UseApiQueryResult<SeckillActivityDetail> {
  return useApiQuery<SeckillActivityDetail>({
    queryKey: withQueryParams(seckillDetailKeyRoot, { actId }),
    query: () => prodApi.getSeckillActivities(actId),
    enabled: actId !== '',
  })
}

/**
 * 活动库存是否可编辑:只有「预告(`UPCOMING`)」阶段可改。
 *
 * 依据 spec Scenario「进行中活动不可改库存」:活动一旦开始(`ONGOING`)或结束(`ENDED`),
 * 库存字段不可编辑;页面据本判据禁用输入并说明原因(文案由后续组按验收口径给)。
 * 这是契约状态枚举上的纯判定,不含任何自拟阈值。
 */
export function isSeckillStockEditable(activity: SeckillActivity): boolean {
  return activity.status === 'UPCOMING'
}

export default useSeckillActivities