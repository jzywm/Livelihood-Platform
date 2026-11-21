/**
 * 找好店数据层(openspec 变更 add-shops-page · 任务 1.1;
 * spec shared-shops-list「列表以服务端筛选与分页取数」,design.md D1 / D5 / D9)。
 *
 * 口径说明(写在此处,避免散落组件内):
 * - 只传契约有的筛选参数(D1):`keyword` / `category` / `minScore`。契约没有 `sortBy` /
 *   `lng` / `lat` / `radius`,本层 MUST NOT 传——多传的参数服务端不认,却会让查询键多出一份
 *   差异,把「同一结果」拆成两份缓存。
 * - 查询键只取 `queryKeys.cred.listMerchants` 的键根,筛选与页码由 `useApiPagedQuery` 内部经
 *   `withQueryParams` 并进键(design D5);本层不拼键、不自造键。为什么必须并进键:查询键是
 *   缓存身份,参数不进键 → 换了筛选仍命中旧缓存,页面会显示上一组筛选的数据。
 * - 受控页码(D9):入参 `page` 是地址栏里的页码。`initialPage` 用它,并用一个 effect 把查询层
 *   内部页码对齐到它(不一致时调 `setPage`),翻页 / 刷新 / 浏览器前进后退只有一份页码真相。
 *   传给查询层的 `params` 故意**不含** `page` / `pageSize`:筛选指纹只由三个筛选项构成,
 *   否则每次翻页都会被当成「筛选变化」而把页码打回第 1 页。
 * - `pageSize` 由调用方传入(页面解析地址栏、默认 12),本层只做 1~100 的收敛,不再硬编码
 *   第二份默认密度(design D5 的每页 12 / 上限 100)。
 * - `minScore` 是 0~100 的数字,不是字符串:0 是合法的「全部」档位,不能当作未传丢掉。
 * - 文本筛选(`keyword` / `category`)归一后为空即 `undefined`:空串既不进 `query` 也不进查询键。
 *   真实后端若把「字段存在即等值过滤」解释成 `keyword = ''`,列表会被过滤成 0 条;`undefined`
 *   则被 `api-client` 的 `buildQuery` 与查询键的 `withQueryParams` 一同跳过,两处身份一致。
 *   超长值在同一处截到契约 `maxLength` 50(`MAX_SHOPS_TEXT_LENGTH`):URL 层不是唯一调用方,
 *   数据层也收一次,保证下发参数不越契约。
 * - 空页经 `isEmpty` 映射成「空」态:四态容器才能落到 `empty` 槽位,由页面在那个槽位渲染
 *   业务空态(design D7),而不是把空列表当成功态渲染成一屏空网格。
 * - 类型一律取契约生成物(`packages/api-client/src/generated/cred.d.ts`),不手写同形 DTO。
 */
import { useEffect, useMemo } from 'react'
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { MAX_PAGE_SIZE, queryKeys, useApiPagedQuery } from '../../../query'
import type { QueryKeyParams, UseApiPagedQueryResult } from '../../../query'

/**
 * 契约生成物类型:CRED-02 出参条目 `MerchantListItem`。
 * 经 generated 聚合入口按服务命名空间取用(服务名用点号访问,bracket 访问服务名会 TS2709)。
 */
export type MerchantListItem = cred.components['schemas']['MerchantListItem']

/** CRED-02 出参分页结构 `MerchantPage`(`PageResult` + `list`),即 `/cred/merchants` GET 的响应体 */
export type MerchantsPage = cred.components['schemas']['MerchantPage']

/**
 * 找好店列表的取数入参:五个字段与 CRED-02 query 参数一一对应。
 *
 * 由页面从地址栏解析后整体传入,本层不读 URL:筛选值保持原类型(`minScore` 是数字),
 * `page` 是地址栏页码(受控值),`pageSize` 由页面给(默认 12)。
 */
export interface ShopsListParams {
  /** 商户名 / 商品关键词(服务端筛选;缺省即不筛) */
  readonly keyword?: string
  /** 品类(自由文本;契约没有枚举,缺省即不筛,不在此造下拉字典) */
  readonly category?: string
  /** 信用分下限(0~100 的数字;缺省即不限) */
  readonly minScore?: number
  /** 地址栏页码(从 1 开始,受控值) */
  readonly page: number
  /** 每页条数(页面默认 12,上限 100 由本层收敛) */
  readonly pageSize: number
}

/** 每页条数下界:契约 `PageSize` 从 1 开始,0 / 负数不是合法页量 */
const MIN_PAGE_SIZE = 1

/**
 * 文本筛选的最大长度(契约 CRED-02:`keyword` / `category` 均为 `string, maxLength: 50`)。
 *
 * 常量只有这一份:地址栏解析(`useShopsQueryParams`)也从此处导入,不各留一个 50。
 * 数据层同样截断,因为地址栏不是唯一调用方——若只有 URL 层截,别的调用方传 51 字符就会
 * 把超长值发给服务端;两层截到同一上限,契约护栏才不依赖「调用方恰好先过了 URL 解析」。
 */
export const MAX_SHOPS_TEXT_LENGTH = 50

/**
 * 每页条数收敛到契约区间 `[1, 100]`。
 * 页量密度由调用方决定(页面默认 12),这里不补第二份默认值,只做入参护栏。
 */
const clampPageSize = (pageSize: number): number =>
  Number.isFinite(pageSize) && pageSize >= MIN_PAGE_SIZE
    ? Math.min(Math.floor(pageSize), MAX_PAGE_SIZE)
    : MIN_PAGE_SIZE

/**
 * 文本筛选归一(去首尾空白 → 截断到契约 `maxLength` 50;归一后为空 → `undefined`)。
 *
 * 截断与 URL 层(`useShopsQueryParams` 的 `normalizeTextFilter`)用同一个
 * `MAX_SHOPS_TEXT_LENGTH`:两层口径一致,不会出现「地址栏截了、数据层没截」。
 *
 * `undefined` 是「未设置」的唯一表达,必须同时满足两个消费方:
 * - 请求:`api-client` 的 `buildQuery` 只跳过 `undefined` / `null`,空串会被拼成 `keyword=`;
 * - 查询键:`withQueryParams` 同样只丢弃 `undefined`,否则「未传」与「空串」会是两份缓存。
 * 所以这里不能返回 `''`,也不能只在其中一处过滤。
 */
const normalizeTextFilter = (value: string | undefined): string | undefined => {
  const trimmed = (value ?? '').trim().slice(0, MAX_SHOPS_TEXT_LENGTH)
  return trimmed === '' ? undefined : trimmed
}

/**
 * 空页判定:本页没有商户是「空」态,不是加载态、也不是错误态。
 * `list` 由 `PageResult` 继承而来,缺字段时按空数组兜底,不崩在渲染期。
 */
const isEmptyPage = (payload: MerchantsPage): boolean => (payload.list?.length ?? 0) === 0

/**
 * 找好店分页查询(hook 形式导出,本组唯一的取数入口)。
 *
 * - 查询键 = `queryKeys.cred.listMerchants` + `withQueryParams({ category, keyword, minScore,
 *   page, pageSize })`,键与请求同出一份参数;
 * - `query` 调 `cred.listMerchants`,只转发契约定义的 `page` / `pageSize` / `keyword` /
 *   `category` / `minScore`,不夹带契约外参数;
 * - 筛选变化时查询层把页码归 1(指纹不含页码),不必由本层重复实现;
 * - 入参 `page` 与查询层内部页码对齐(design D9),地址栏是唯一页码真相。
 */
export function useMerchantsQuery(params: ShopsListParams): UseApiPagedQueryResult<MerchantsPage> {
  const { minScore, page, pageSize } = params
  // 空白筛选归一为 undefined:既不进 query、也不进查询键(理由见 normalizeTextFilter)
  const keyword = normalizeTextFilter(params.keyword)
  const category = normalizeTextFilter(params.category)

  // 只有筛选项进指纹:page / pageSize 若并入,翻页就会被判成「筛选变化」而重置页码
  const filters = useMemo<QueryKeyParams>(
    () => ({ keyword, category, minScore }),
    [keyword, category, minScore],
  )

  const result = useApiPagedQuery<MerchantsPage>({
    queryKey: queryKeys.cred.listMerchants,
    // 只转发契约参数:多传的 `sortBy` / `lng` / `lat` / `radius` 不会生效,只会污染查询键
    query: ({ page: requestPage, pageSize: requestPageSize }) =>
      credApi.listMerchants({
        page: requestPage,
        pageSize: requestPageSize,
        keyword,
        category,
        minScore,
      }),
    params: filters,
    pageSize: clampPageSize(pageSize),
    initialPage: page,
    isEmpty: isEmptyPage,
  })

  const { page: currentPage, setPage } = result

  // 地址栏页码变了(翻页 / 前进后退 / 刷新)就对齐内部 pager;不等时下一轮渲染自然收敛
  useEffect(() => {
    if (currentPage !== page) setPage(page)
  }, [currentPage, page, setPage])

  return result
}

export default useMerchantsQuery