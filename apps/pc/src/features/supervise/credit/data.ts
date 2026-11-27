/**
 * 信用总览数据层(openspec 变更 add-supervise-pages · 任务 3.1 / 3.2;
 * spec「信用总览」、design.md D2)。
 *
 * 取数链路(页面与组件都不直连端点):
 * 1. 主体清单:CRED-02 `listMerchants`,每页 20 个主体(D2「逐页取 20 个主体」),
 *    查询键复用查询层已登记的 `queryKeys.cred.listMerchants`;
 * 2. 分数聚合:对本页主体逐一调用 CRED-12 `getScores`,并发上限 6 与单条降级在
 *    `./aggregate.ts`;查询键复用 `queryKeys.cred.getScores`,本页主体编号经
 *    `withQueryParams` 并进键(不自造键根)。
 *
 * 只读约束:本模块不判角色、不判权限,受限表达由越权收口组统一补齐(spec「监管越权分层与
 * 整页拦截分离」);本模块也不定义分档阈值——分档走 `@minsheng/shared` 的统一函数。
 *
 * 类型一律取契约生成物(`./aggregate.ts` 再导出),不手写同形 DTO。
 */
import { useQueryClient } from '@tanstack/react-query'
import { cred as credApi } from '@minsheng/api-client'
import { queryKeys, useApiPagedQuery, useApiQuery, withQueryParams } from '../../../query'
import type { PageParams, UseApiPagedQueryResult, UseApiQueryResult } from '../../../query'
import { aggregateScores } from './aggregate'
import type {
  MerchantSubject,
  MerchantSubjectPage,
  SubjectScore,
  SubjectScoreOutcome,
} from './aggregate'

/**
 * 每页主体数:design.md D2「逐页取 20 个主体」定值。
 * 同时是该页 CRED-12 聚合的最大请求数上限(实际并发仍按 6 限流)。
 */
export const CREDIT_PAGE_SIZE = 20

/** 本页主体清单:契约 `list` 虽由 PageResult 继承为必填,缺字段时仍兜底空数组,不崩在渲染期 */
const subjectsOf = (page: MerchantSubjectPage): readonly MerchantSubject[] => page.list ?? []

/** 空页判定:本页没有主体是「空」态,不是加载态也不是错误态 */
const isEmptyPage = (page: MerchantSubjectPage): boolean => subjectsOf(page).length === 0

/** 主体清单取数(生产路径):CRED-02,参数只传契约已有的 `page` / `pageSize` */
export const loadMerchantSubjects = (params: PageParams): Promise<MerchantSubjectPage> =>
  credApi.listMerchants({ page: params.page, pageSize: params.pageSize })

/** 单主体信用分取数(生产路径):CRED-12 `getScores(subjectId)` */
export const loadSubjectScore = (subjectId: string): Promise<SubjectScore> =>
  credApi.getScores(subjectId)

/**
 * 信用总览的注入面:两段取数各一个函数。
 * 生产路径用 `DEFAULT_CREDIT_LOADERS`;测试可注入替身,把「限并发 / 单条失败」确定化。
 */
export interface CreditLoaders {
  /** 本页主体清单(CRED-02) */
  readonly loadSubjects: (params: PageParams) => Promise<MerchantSubjectPage>
  /** 单主体信用分(CRED-12) */
  readonly loadScore: (subjectId: string) => Promise<SubjectScore>
}

/** 生产取数:两个端点函数各一条,互不聚合 */
export const DEFAULT_CREDIT_LOADERS: CreditLoaders = {
  loadSubjects: loadMerchantSubjects,
  loadScore: loadSubjectScore,
}

/** 主体清单分页查询的入参 */
export interface UseCreditSubjectsOptions {
  /** 取数注入;缺省走 CRED-02 端点函数 */
  readonly loadSubjects?: CreditLoaders['loadSubjects']
  /** 每页主体数;缺省 20(D2) */
  readonly pageSize?: number
}

/**
 * 主体清单查询结果:在原分页结果上补一份「原始拒绝错误」。
 *
 * 为什么需要:`RequestState.forbidden` 只保留 message,`traceId` / `code` 留在原始 `ApiError`
 * 上;列表被服务端拒绝时,页面仍要能呈现可追溯的 traceId(任务 5.1)。
 */
export interface CreditSubjectsResult extends UseApiPagedQueryResult<MerchantSubjectPage> {
  /** 列表请求被拒绝时的原始错误(仅 forbidden 态有值;非 forbidden 时为 undefined) */
  readonly restrictedError?: unknown
}

/**
 * 主体清单分页查询。
 *
 * - 查询键 = `queryKeys.cred.listMerchants` + `{ page, pageSize }`(由查询层 `withQueryParams`
 *   并进键),不同页各自缓存,不自造键;
 * - 空页映射成「空」态,四态渲染交 `DataStateBoundary`;
 * - 只取本页 20 个主体;分数不在这里取,由 `useAggregatedScores` 按页聚合(D2 的分工);
 * - forbidden 时额外从同一查询键的缓存里取回原始 `ApiError`(查询层封装不暴露 error),
 *   供页面渲染带 traceId 的受限表达;不改查询层、不新造请求。
 */
export function useCreditSubjects({
  loadSubjects = loadMerchantSubjects,
  pageSize = CREDIT_PAGE_SIZE,
}: UseCreditSubjectsOptions = {}): CreditSubjectsResult {
  const result = useApiPagedQuery<MerchantSubjectPage>({
    queryKey: queryKeys.cred.listMerchants,
    query: ({ page, pageSize: currentPageSize }) =>
      loadSubjects({ page, pageSize: currentPageSize }),
    pageSize,
    isEmpty: isEmptyPage,
  })
  const client = useQueryClient()

  // 与查询层同一份键:`{ page, pageSize }` 经 withQueryParams 归一后即该次请求的缓存键
  const listError =
    result.state.status === 'forbidden'
      ? client.getQueryState(
          withQueryParams(queryKeys.cred.listMerchants, {
            page: result.page,
            pageSize: result.pageSize,
          }),
        )?.error
      : undefined

  return { ...result, ...(listError === undefined ? {} : { restrictedError: listError }) }
}

/** 按页聚合查询的入参 */
export interface UseAggregatedScoresOptions {
  /** 本页主体编号(保持清单顺序) */
  readonly subjectIds: readonly string[]
  /** 单主体取数注入;缺省走 CRED-12 端点函数 */
  readonly loadScore?: CreditLoaders['loadScore']
}

/**
 * 按页聚合查询:一次查询代表「本页这批主体的分数」,内部限并发 6 且单条降级。
 *
 * - 查询键复用 `queryKeys.cred.getScores`,参数是本页主体编号的稳定拼接:
 *   同一批主体复用缓存,页码 / 筛选变化即换一份结果;
 * - 主体为空时不发请求(`enabled: false`),不构造一条无意义的聚合;
 * - 结果顺序与入参一致,渲染层按 `subjectId` 取行状态即可。
 */
export function useAggregatedScores({
  subjectIds,
  loadScore = loadSubjectScore,
}: UseAggregatedScoresOptions): UseApiQueryResult<readonly SubjectScoreOutcome[]> {
  return useApiQuery<readonly SubjectScoreOutcome[]>({
    queryKey: withQueryParams(queryKeys.cred.getScores, { subjectIds: subjectIds.join(',') }),
    query: () => aggregateScores(subjectIds, loadScore),
    enabled: subjectIds.length > 0,
  })
}

export default useCreditSubjects