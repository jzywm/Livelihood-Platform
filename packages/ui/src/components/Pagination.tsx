import { Pagination as AntdPagination } from 'antd'
import type { ReactNode } from 'react'

/**
 * 后台列表分页的显式透传面(openspec 变更 add-backoffice-data-table · 任务 3.2)。
 *
 * 收窄依据:
 * - design.md 迁移计划 3「收窄 `Pagination`，迁移现有 2 个调用点」与 Goals「分页一律服务端化」；
 * - spec「分页页码以地址栏为唯一来源」:页码与每页条数 MUST 来自地址栏,越界页码 MUST 归入可解释的
 *   空态或纠正到末页——两者都要求页码 / 页大小是**受控**参数,而不是组件内部私藏的非受控初值。
 *
 * 收窄前 `PaginationProps = AntdPaginationProps`,antd 的 `defaultCurrent` / `defaultPageSize` /
 * `onShowSizeChange` / `simple` / `size` / `itemRender` / `responsive` / `showQuickJumper` 等
 * 全部从页面层可达:页面写一个 `defaultPageSize` 就能让页大小绕过地址栏,服务端分页的口径立刻分叉。
 * 收窄后只留后台列表真正需要的六项,其余一律移除:
 * - 非受控初值(`defaultCurrent` / `defaultPageSize`):页码与页大小只能由调用方从地址栏派生后传入;
 * - `onShowSizeChange`:改页大小已由 `onChange` 的第二个参数带回,单一回调避免「两个回调各改一半」;
 * - 纯外观件(`simple` / `size` / `itemRender` / `responsive` / `showQuickJumper` 等):后台列表
 *   统一形态,页面不应逐页改分页外观。
 *
 * 行为不回退:现有 2 个调用点(`ShopsPage` 与 `RankingsList` 的 `RankingsPagination`)只用到
 * `current` / `pageSize` / `total` / `onChange` / `showSizeChanger`,全部有等价表达;
 * 缺省「共 N 条」总数文案与缺省显示每页条数切换器的既有口径也原样保留。
 */
export interface PaginationProps {
  /** 当前页码(1 起),MUST 由调用方从地址栏派生(spec「分页页码以地址栏为唯一来源」) */
  current: number
  /** 每页条数,MUST 由调用方从地址栏派生;本组件不用它切片数据,只用于算页数 */
  pageSize: number
  /** 服务端返回的总条数(不是当前页条数):总页数由它与 `pageSize` 算出 */
  total: number
  /**
   * 页码 / 每页条数变更回调:`page` 为目标页码,`pageSize` 为当前的每页条数。
   * 本组件不发请求、不切片,由调用方改写地址栏并重新取数(服务端分页的唯一正确姿势)。
   */
  onChange: (page: number, pageSize: number) => void
  /** 是否显示每页条数切换器,缺省 true;页大小由契约定死的列表传 false */
  showSizeChanger?: boolean
  /** 总数文案槽位,缺省「共 N 条」;单位不同的列表可换文案(如「共 N 家」) */
  showTotal?: (total: number) => ReactNode
}

/** 缺省总数文案:后台表格必须带分页(03 §2.3),「共 N 条」是既有口径 */
const DEFAULT_SHOW_TOTAL = (total: number): string => `共 ${total} 条`

/**
 * 分页二次封装:缺省带「共 N 条」与每页条数切换(03 §2.3 表格必须带分页)。
 *
 * 只把上面六个 props 逐个显式传给 antd,**不做 `...rest` 透传**——透传面就是这六个,
 * 多一个属性都不可能从页面层漏进底层组件。
 */
export function Pagination({
  current,
  pageSize,
  total,
  onChange,
  showSizeChanger = true,
  showTotal,
}: PaginationProps) {
  return (
    <AntdPagination
      current={current}
      pageSize={pageSize}
      total={total}
      onChange={onChange}
      showSizeChanger={showSizeChanger}
      showTotal={showTotal ?? DEFAULT_SHOW_TOTAL}
    />
  )
}
