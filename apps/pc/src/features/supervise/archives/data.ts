/**
 * 监管端「全量档案核验」(R-02)数据层 —— openspec 变更 add-supervise-pages ·
 * 任务 1.1(列表筛选与分页)/ 1.3(抽屉档案取数);spec Requirement「全量档案核验列表」、
 * design.md D4(档案抽屉复用 `ArchiveCard`,不新建详情页)。
 *
 * 口径逐条写在此处,页面与组件不再各写一遍:
 * - 列表端点:`CRED-3` `GET /cred/merchants/audit`,出参 `MerchantAuditPage`
 *   (必填 `certStatus` 与可选 `anomalyTags` 均来自该契约);类型取生成物,不手写同形 DTO。
 * - 查询键只取 `queryKeys.cred.listMerchantsAudit`(父 agent Ruling 3:已登记的键,禁止自造),
 *   筛选参数由查询层 `useApiPagedQuery` 经 `withQueryParams` 并进键;
 *   参数指纹变化时**查询层把页码归 1**,本层不另存页码、不手工 setPage(1)。
 * - 筛选只传契约 query 声明过的 `industry` / `certStatus` / `keyword`
 *   (`packages/api-client/src/generated/cred.d.ts` 的 `/cred/merchants/audit` 段),
 *   契约没有的条件一律不传、不自造参数名。
 * - 文本筛选在本层 trim 归一:空串 / 纯空白视为「不筛」,参数**消失**而不是下发空串——
 *   于是「清空筛选」在查询键、请求与缓存三处表现一致。
 * - 每页条数取查询层既有的 `DEFAULT_PAGE_SIZE`(20),不自拟另一档;上限 100 由查询层归一。
 * - 本页无条目(`list` 为空)由 `isEmpty` 映射成「空」态,与加载态 / 错误态分开。
 * - 抽屉档案:`CRED-4` `GET /cred/merchants/{merchantId}` 的 `archive`(证照 / 处罚 / 抽检 /
 *   异常标记)是这三个分区的唯一契约来源;键根取已登记的 `queryKeys.cred.getMerchants`,
 *   参数名与契约 path 参数同名(`merchantId`)。契约取不到的字段不做本地编造(design D4 /
 *   父 agent Ruling 6),分区空态交 `ArchiveCard` 呈现。
 */
import { useQueryClient } from '@tanstack/react-query'
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import {
  DEFAULT_PAGE_SIZE,
  queryKeys,
  useApiPagedQuery,
  useApiQuery,
  withQueryParams,
} from '../../../query'
import type { UseApiPagedQueryResult, UseApiQueryResult } from '../../../query'
import type { CertStatusValue } from './certStatus'

/** 列表条目:契约 `MerchantAuditItem`(商户编号 / 名称 / 行业 / 证照状态 / 信用分 / 异常标记 / 更新时间) */
export type MerchantAuditItem = cred.components['schemas']['MerchantAuditItem']

/** 列表分页结构:契约 `MerchantAuditPage`(`PageResult` + 条目列表) */
export type MerchantAuditPage = cred.components['schemas']['MerchantAuditPage']

/** 一店一档聚合:`MerchantDetail` 的 `archive` 是抽屉三分区的数据来源 */
export type MerchantDetail = cred.components['schemas']['MerchantDetail']

/** 商户档案:证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分 / 异常标记 */
export type MerchantArchive = cred.components['schemas']['MerchantArchive']

/** 每页条数:沿用查询层既有缺省(契约未给缺省值,`query/pagination.ts:17` 登记 20) */
export const SUPERVISE_ARCHIVES_PAGE_SIZE = DEFAULT_PAGE_SIZE

/** 列表筛选条件:三个字段与契约 query 参数一一对应(缺省即不筛) */
export interface MerchantsAuditFilters {
  /** 行业(自由文本,契约 `industry`) */
  readonly industry?: string
  /** 证照状态(契约枚举 `CertStatus`) */
  readonly certStatus?: CertStatusValue
  /** 商户名 / 编号关键词(契约 `keyword`) */
  readonly keyword?: string
}

/**
 * 文本筛选归一:去首尾空白,空串 / 纯空白视为「无筛选」。
 * 依据:契约把 `industry` / `keyword` 声明为可选字符串,空串等价于未选;
 * 在数据层归一并让参数消失,查询键与请求就始终是同一个值(不依赖控件层删参数)。
 */
const normalizeText = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 本页条目:契约 `list` 由 `PageResult` 继承为必填,缺字段时兜底空数组,不在渲染期崩 */
export const auditRowsOf = (page: MerchantAuditPage): readonly MerchantAuditItem[] => page.list ?? []

/** 空页判定:本页没有条目是「空」态(不是加载态,也不是错误态) */
const isEmptyPage = (page: MerchantAuditPage): boolean => auditRowsOf(page).length === 0

/**
 * 核验列表查询结果:在原分页结果上补一份「原始拒绝错误」。
 *
 * `RequestState.forbidden` 只保留 message,`traceId` / `code` 在原始 `ApiError` 上;
 * 列表被服务端拒绝时页面仍要呈现可追溯的 traceId(任务 5.1)。
 */
export interface MerchantsAuditQueryResult extends UseApiPagedQueryResult<MerchantAuditPage> {
  /** 列表请求被拒绝时的原始错误(仅 forbidden 态有值) */
  readonly restrictedError?: unknown
}

/**
 * 全量档案核验列表查询(本页唯一的列表取数入口)。
 *
 * - 查询键 = `queryKeys.cred.listMerchantsAudit` + `withQueryParams({ industry, certStatus, keyword, page, pageSize })`;
 * - `query` 调 `credApi.listMerchantsAudit`,收到与查询键同一组参数;
 * - 筛选条件变化 → 参数指纹变化 → 查询层把页码归 1(渲染期重置,不会先用旧页码发一次请求);
 * - 文本筛选先 trim 归一,空值不以空串下发;
 * - forbidden 时额外从同一查询键的缓存里取回原始 `ApiError`,供页面呈现带 traceId 的受限表达。
 */
export function useMerchantsAuditQuery({
  industry,
  certStatus,
  keyword,
}: MerchantsAuditFilters): MerchantsAuditQueryResult {
  const normalizedIndustry = normalizeText(industry)
  const normalizedKeyword = normalizeText(keyword)

  const result = useApiPagedQuery<MerchantAuditPage>({
    queryKey: queryKeys.cred.listMerchantsAudit,
    query: ({ page, pageSize }) =>
      credApi.listMerchantsAudit({
        page,
        pageSize,
        // 归一后为空即「参数消失」:不把 `industry: undefined` / 空串带到请求上
        ...(normalizedIndustry === undefined ? {} : { industry: normalizedIndustry }),
        ...(certStatus === undefined ? {} : { certStatus }),
        ...(normalizedKeyword === undefined ? {} : { keyword: normalizedKeyword }),
      }),
    // 筛选参数经 withQueryParams 并进键;undefined 由查询层丢弃,键与请求保持同一组
    params: { industry: normalizedIndustry, certStatus, keyword: normalizedKeyword },
    pageSize: SUPERVISE_ARCHIVES_PAGE_SIZE,
    isEmpty: isEmptyPage,
  })

  const client = useQueryClient()
  // 与查询层同一份键(undefined 参数被 withQueryParams 丢弃),读回该次请求的原始错误
  const listError =
    result.state.status === 'forbidden'
      ? client.getQueryState(
          withQueryParams(queryKeys.cred.listMerchantsAudit, {
            page: result.page,
            pageSize: result.pageSize,
            industry: normalizedIndustry,
            certStatus,
            keyword: normalizedKeyword,
          }),
        )?.error
      : undefined

  return { ...result, ...(listError === undefined ? {} : { restrictedError: listError }) }
}

/**
 * 抽屉档案查询键:一店一档键根 + `merchantId`。
 *
 * 键根取已登记的 `queryKeys.cred.getMerchants`,参数名与契约 path 参数同名;
 * 一店一档页(`features/shop-detail/data/merchant.ts` 的 `merchantDetailKey`)用同一份键根与
 * 同一参数名构造,因此两处命中同一份缓存——本组不自造键、也不复制一套端点函数。
 */
export const auditArchiveKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchants, { merchantId })

/**
 * 抽屉档案查询(R-02 行点击后展示证照 / 处罚 / 抽检)。
 *
 * - `query` 恒调既有端点 `credApi.getMerchants(merchantId)`(CRED-4),不新增接口;
 * - `enabled: merchantId !== ''`:行数据必带编号,空值时不发 `/cred/merchants/` 这种无意义请求;
 * - 四态交 `DataStateBoundary`(抽屉内局部四态,不整页拦截);本层不把错误吞成空档案,
 *   也不编造静态档案。
 */
export function useAuditArchive(merchantId: string): UseApiQueryResult<MerchantDetail> {
  return useApiQuery<MerchantDetail>({
    queryKey: auditArchiveKey(merchantId),
    query: () => credApi.getMerchants(merchantId),
    enabled: merchantId !== '',
  })
}