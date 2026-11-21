/**
 * S-01 找好店列表页(openspec 变更 add-shops-page · 任务 1.2 / 3.2 / 4.1 / 4.2;
 * spec shared-shops-list 全部五个 Requirement,design.md D4 / D5 / D6 / D7 / D8 / D9)。
 *
 * 页面只做四件事:
 * 1. 页面壳:版心与 h1「找好店」交给 `@minsheng/ui` 的 `PageLayout`,页面不自持版心宽度 /
 *    间距字面量;页面根不是 `<main>`——主地标由 `RootLayout` 唯一提供;
 * 2. 结果计数:`共 {total} 家 · 已按信用分排序`,`total` 取 CRED-02 服务端返回的总数
 *    (`MerchantsPage.total`,不是当前页条数);文案不出现「竞价排名」等诱导表述
 *    (design.md D1,非竞价口径 P-01);
 * 3. 四态承载(D7):加载 / 空 / 错误 / 无权限统一由 `DataStateBoundary` 承担。骨架形态
 *    `{ shape: 'cards', count: pageSize }`,骨架卡数 = 页大小(12),与满页卡片同构;
 *    错误态只替换标题并把 `retry` 交给容器,kind → 文案的映射由容器内部完成,本页不复制一份;
 *    空态的三个槽位由 `ShopsEmptyState` 计算。空态成因先判页码越界(D10:`page > 1` 且当前页
 *    为空),再落到 D8 的三类成因;越界给「回到第 1 页」,不套用区域未覆盖的文案;
 * 4. 分页(3.2):仅当服务端 `total > pageSize` 时渲染 `@minsheng/ui` 的 `Pagination`;
 *    `current` 取地址栏页码,`onChange` 经 `setPage` 写回地址栏(push),刷新 / 前进后退都
 *    只有一份页码真相(design.md D5 / D9)。
 *
 * 取数链路:地址栏参数(`useShopsQueryParams`)→ 服务端分页查询(`useMerchantsQuery`)→
 * `RequestState` → 四态容器。页面不在客户端二次过滤或重排(spec「列表以服务端筛选与分页取数」)。
 *
 * 不写角色判断:登录守卫在路由层(`/shops` 的 RequireAuth),页面不做角色分化(spec
 * 「找好店页面按登录身份可见」);无权限态用容器缺省的「返回工作台」(`/`)入口。
 *
 * 路由映射不归本页(D6):本文件只导出组件,`routes/pages.ts` 的接入由 enable-shared-pages 完成。
 */
import { PageLayout, Pagination } from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { MerchantGrid } from '../features/shops/MerchantGrid'
import { ShopsFilterBar } from '../features/shops/ShopsFilterBar'
import {
  isEmptyPage,
  resolveEmptyCause,
  resolveShopsEmptySlots,
} from '../features/shops/ShopsEmptyState'
import type { ShopsEmptyKind } from '../features/shops/ShopsEmptyState'
import { useMerchantsQuery } from '../features/shops/data/merchants'
import { useShopsQueryParams } from '../features/shops/useShopsQueryParams'

/**
 * 结果计数文案(任务 1.2 / 任务 Ruling 固定为「共 {total} 家 · 已按信用分排序」)。
 * 只描述分页总数与既有排序口径,不写「竞价排名」这类诱导表述。
 */
const RESULT_COUNT_SUFFIX = '已按信用分排序'

/** 列表区域的四态容器标识:状态切换时容器不换,断言据此取同一个区域(D7) */
const LIST_TEST_ID = 'shops-list'

/** 列表区域的区域名(可访问名称) */
const LIST_LABEL = '商户列表'

/** 错误态标题槽位:只替换标题,失败原因与 kind 提示仍由容器按 `ApiError.kind` 映射 */
const ERROR_TITLE = '列表加载失败'

/** 分页区域的区域名:分页只在 total > pageSize 时出现,不是每页固定结构 */
const PAGINATION_LABEL = '列表分页'

export function ShopsPage() {
  const { params, setFilter, setPage, resetFilters, restoreLastFilters, hasLastFilters } =
    useShopsQueryParams()
  const { state, data, retry } = useMerchantsQuery(params)

  // 计数与分页都只认服务端成功态的数据:加载 / 空 / 错误时不伪造「共 0 家」,
  // 也不留下上一轮的旧计数冒充本次成功(任务 4.2 注意 4)。
  const successPage = state.status === 'success' ? state.data : undefined
  // 空态也要拿服务端 total:判断页码是否越界(D10)需要用总数算末页
  const total = data?.total ?? 0

  // 分页出现条件:用服务端 total 判断,不在前端按当前页条数估算(任务 3.2 注意 1、2)
  const showPagination = successPage !== undefined && total > params.pageSize

  // D10:页码越界优先于 D8 三类成因——`page > 1` 且当前页没有内容时,空的原因是页码本身,
  // 不是筛选过窄或区域未覆盖(清空筛选解决不了,文案与动作都必须换)
  const pageOutOfRange =
    params.page > 1 && (state.status === 'empty' || isEmptyPage(params, total, params.pageSize))
  const emptyCause: ShopsEmptyKind = pageOutOfRange ? 'PAGE_OUT_OF_RANGE' : resolveEmptyCause(params)

  // 空态槽位:成因判定 + 文案与动作分级全在 ShopsEmptyState 内
  const empty = resolveShopsEmptySlots({
    cause: emptyCause,
    hasLastFilters,
    onClearFilters: resetFilters,
    onRestoreLastFilters: restoreLastFilters,
    onGoToFirstPage: () => setPage(1),
  })

  return (
    <PageLayout title="找好店" testId="shops-page-container">
      {successPage === undefined ? null : (
        <p data-testid="shops-result-count">共 {total} 家 · {RESULT_COUNT_SUFFIX}</p>
      )}

      {/* 请求期间禁用筛选(四态设计说明 §4.2「工具栏保持可用外观但请求期间禁用」);
          筛选值仍是地址栏的受控值,任一筛选变化由 useShopsQueryParams 把页码归 1 */}
      <ShopsFilterBar
        value={params}
        onChange={setFilter}
        disabled={state.status === 'loading'}
      />

      {/* D7:四态容器归页面。骨架卡数 = 页大小(12),与满页卡片同构;
          错误态只给标题与重试,kind → 文案的映射由容器内部负责,页面不拼第二份 */}
      <DataStateBoundary
        state={state}
        label={LIST_LABEL}
        testId={LIST_TEST_ID}
        shape={{ shape: 'cards', count: params.pageSize }}
        onRetry={retry}
        errorTitle={ERROR_TITLE}
        emptyTitle={empty.title}
        emptyDescription={empty.description}
        emptyAction={empty.action}
      >
        {(page) => <MerchantGrid merchants={page.list ?? []} />}
      </DataStateBoundary>

      {showPagination ? (
        <nav aria-label={PAGINATION_LABEL} data-testid="shops-pagination">
          {/* 页码以地址栏为准(D9):current 取 params.page,翻页经 setPage 写回 URL(push);
              页量固定 12、进 URL,故不开放每页条数切换 */}
          <Pagination
            current={params.page}
            pageSize={params.pageSize}
            total={total}
            showSizeChanger={false}
            onChange={setPage}
          />
        </nav>
      ) : null}
    </PageLayout>
  )
}

export default ShopsPage