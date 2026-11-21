import { Table } from '@minsheng/ui'
import type { TableColumn } from '@minsheng/ui'
import { acc } from '@minsheng/api-client'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { queryKeys, useApiPagedQuery } from '../../query'
import type { PageParams } from '../../query'

/**
 * 示例数据区域(tasks 3.3 / 4.4):把「端点层 → 查询层 → 请求态映射 → 四态容器 → 骨架屏」
 * 串起来的唯一样板,后续页面照此接入,不再各自拼请求态与查询键。
 *
 * 取数已从运维端点 `/gateway/routes` 换成业务端点 ACC-10 `GET /acc/wallet/flows`
 * (tasks 4.4「接一个真实端点打通链路」):
 * - 端点函数 `acc.listWalletFlows`(参数 `page` / `pageSize` 均为契约可选项,无需额外必填参数);
 * - 一律经查询层的 `useApiPagedQuery` + `queryKeys.acc.listWalletFlows`,组件内不出现 request / fetch;
 * - 断网 → 错误态带重试;业务码 2002 → 无权限态;首屏 → 骨架屏且内容到达不位移;
 *   翻页 → 下一页携带 `page=2`,回翻已被缓存的页不重复请求(spec「翻页不重复请求」)。
 */
export type WalletFlowPage = Awaited<ReturnType<typeof acc.listWalletFlows>>

/** 单行流水:`WalletFlowPage.list` 的元素类型,取自端点返回类型,不手写同形 DTO */
export type WalletFlow = NonNullable<WalletFlowPage['list']>[number]

/**
 * 取数:经查询层调用业务端点(`@minsheng/api-client`),组件与页面都不直发请求(lint 规则 2)。
 * 返回类型即端点函数的返回类型,原来手写的 `request<{ routes?: GatewayRoute[] }>` 响应包形状已删除。
 */
export const loadWalletFlows = (params: PageParams): Promise<WalletFlowPage> =>
  acc.listWalletFlows({ page: params.page, pageSize: params.pageSize })

/** 表格列:骨架屏的列数直接取本表列定义,保证骨架与数据态同构 */
export const DEMO_COLUMNS: TableColumn<WalletFlow>[] = [
  { title: '流水号', dataIndex: 'flowId', key: 'flowId' },
  { title: '类型', dataIndex: 'type', key: 'type' },
  { title: '金额(元)', dataIndex: 'amount', key: 'amount' },
]

/** 每页条数:与骨架屏行数取同一个值,首屏满页时骨架与数据态行数一致 */
export const DEMO_PAGE_SIZE = 3

/** 首屏占位行数(一屏默认行数):数据恰为这么多行时,骨架与数据态的行数一致 */
export const DEMO_SKELETON_ROWS = DEMO_PAGE_SIZE

/** 本页流水:契约 `PageResult.list` 为必填,这里仍兜底空数组,缺字段时不至于崩在渲染期 */
const rowsOf = (page: WalletFlowPage): WalletFlow[] => page.list ?? []

/** 空页判定:分页端点的空态是「本页没有流水」,不是空白 */
const isEmptyPage = (page: WalletFlowPage): boolean => rowsOf(page).length === 0

export interface DemoDataRegionProps {
  /**
   * 取数函数:生产路径缺省走 ACC 端点(经查询层);测试注入以分别驱动四态与翻页。
   * 入参是查询层的统一分页约定 `{ page, pageSize }`,返回值是端点层的分页结构。
   */
  load?: (params: PageParams) => Promise<WalletFlowPage>
}

export function DemoDataRegion({ load = loadWalletFlows }: DemoDataRegionProps) {
  const { state, page, pageSize, nextPage, previousPage, hasPreviousPage, retry } =
    useApiPagedQuery<WalletFlowPage>({
      queryKey: queryKeys.acc.listWalletFlows,
      query: load,
      pageSize: DEMO_PAGE_SIZE,
      isEmpty: isEmptyPage,
    })

  return (
    <DataStateBoundary
      label="钱包流水(示例数据区域)"
      testId="demo-region"
      state={state}
      shape={{ rows: DEMO_SKELETON_ROWS, columns: DEMO_COLUMNS.length, header: true }}
      onRetry={retry}
    >
      {(flowPage) => (
        <div data-testid="demo-region-table">
          <Table<WalletFlow>
            rowKey="flowId"
            columns={DEMO_COLUMNS}
            dataSource={rowsOf(flowPage)}
            pagination={false}
          />
          {/* 分页控件只调用查询层的翻页动作,自身不发请求 */}
          <div data-testid="demo-region-pager">
            <button type="button" onClick={previousPage} disabled={!hasPreviousPage}>
              上一页
            </button>
            <span>{`第 ${page} 页 / 每页 ${pageSize} 条 / 共 ${flowPage.total} 条`}</span>
            <button type="button" onClick={nextPage}>
              下一页
            </button>
          </div>
        </div>
      )}
    </DataStateBoundary>
  )
}

export default DemoDataRegion