import { Table as AntdTable } from 'antd'
import type { TableColumnsType, TableProps as AntdTableProps } from 'antd'
import type { ReactNode } from 'react'
import { Empty } from './Empty'

/** 列定义类型与 AntD 同源:页面不引 antd 也能拿到列类型(05 §3「组件 props 显式类型」) */
export type TableColumn<RecordType> = TableColumnsType<RecordType>[number]

export type TableProps<RecordType = Record<string, unknown>> = AntdTableProps<RecordType> & {
  /** 无数据时的空态内容;缺省走本包 Empty(说清「为什么空」+ 引导动作,03 §4) */
  emptyText?: ReactNode
}

/**
 * 表格二次封装(03 §2.3:必须有加载态、空态含引导、分页)。
 * 空态默认接到本包 Empty,页面不必各自写第二份空态;loading / pagination 由 props 透传。
 */
export function Table<RecordType = Record<string, unknown>>({
  emptyText,
  locale,
  ...rest
}: TableProps<RecordType>) {
  return (
    <AntdTable<RecordType> {...rest} locale={{ emptyText: emptyText ?? <Empty />, ...locale }} />
  )
}
