import { Empty as AntdEmpty } from 'antd'
import type { EmptyProps as AntdEmptyProps } from 'antd'
import type { ReactNode } from 'react'

const DEFAULT_EMPTY_TEXT = '暂无数据'

export interface EmptyProps extends Omit<AntdEmptyProps, 'description'> {
  /** 空态说明:讲清「为什么空」(03 §4 空态) */
  description?: ReactNode
  /** 空态引导动作,如「去创建」「去提交」;弹窗与表格共用同一份空态 */
  action?: ReactNode
}

/** 空态二次封装:文案 + 可选引导动作,禁止页面各自拼一份空态(03 §1) */
export function Empty({ description, action, ...rest }: EmptyProps) {
  return (
    <AntdEmpty
      {...rest}
      description={
        <>
          <span>{description ?? DEFAULT_EMPTY_TEXT}</span>
          {action}
        </>
      }
    />
  )
}
