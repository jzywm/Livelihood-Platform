import { Pagination as AntdPagination } from 'antd'
import type { PaginationProps as AntdPaginationProps } from 'antd'

export type PaginationProps = AntdPaginationProps

/** 分页二次封装:缺省带「共 N 条」与每页条数切换(03 §2.3 表格必须带分页) */
export function Pagination({ showSizeChanger = true, showTotal, ...rest }: PaginationProps) {
  return (
    <AntdPagination
      {...rest}
      showSizeChanger={showSizeChanger}
      showTotal={showTotal ?? ((total) => `共 ${total} 条`)}
    />
  )
}
